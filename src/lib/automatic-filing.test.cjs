const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./automatic-filing-test-helper.cjs');
for (const [text, type] of [
  ['Avis de contravention ANTAI amende forfaitaire 135 euros.', 'contravention'],
  ['Mise en demeure URSSAF cotisations sociales référence 12345 montant 150 euros.', 'mise_en_demeure'],
  ['Incident de paiement et retard de paiement, veuillez régler votre dette.', 'retard_paiement'],
  ['FACTURE numéro 123 total TTC 120 euros TVA 20 euros facture fournisseur.', 'facture'],
  ['AVIS D’IMPÔT direction générale des finances publiques impôt sur les sociétés.', 'impot'],
  ['Certificat d’immatriculation carte grise du titulaire sans plaque lisible.', 'certificat_immatriculation'],
  ['Déclaration de sinistre constat amiable accident de la circulation.', 'sinistre'],
  ['Permis de conduire numéro de permis titulaire catégories de permis.', 'permis_conduire'],
  ['Carte nationale d’identité identité française numéro de carte.', 'carte_identite'],
  ['Saisie administrative à tiers détenteur SATD avis de saisie.', 'satd'],
  ['Avis de cotisation pour votre caisse de retraite, courrier annuel.', 'avis_cotisation'],
  ['Notification de cession de créance à votre société.', 'cession_creance'],
  ['Avis de cotisation URSSAF société concernant le trimestre.', 'urssaf'],
  ['Courrier de bienvenue à votre nouveau contrat de travail.', 'document'],
]) {
 test(`automatic filing: ${type} is created without manual confirmation or email`, async () => {
   const s = harness(text); const result = await s.api.processPendingEmailScans('scan');
   assert.equal(result.processed, 1, JSON.stringify(result));
   const document = s.records.find((r) => r.kind === 'courrier' || r.kind === 'contravention');
   assert.equal(document.kind === 'contravention' ? 'contravention' : document.type, type);
   assert.equal(s.mails.length, 0);
   assert.equal(document.visibleClient, false);
   assert.equal(s.writes.at(-1).data.errorMessage === undefined, false);
 });
}
test('unreadable scans are preserved as sendable generic documents', async () => {
 const s = harness('', { ocrFails: true }); const r = await s.api.processPendingEmailScans('scan');
 assert.equal(r.processed, 1); assert.equal(s.records[0].type, 'document');
 assert.equal(s.records[0].fileData.toString(), 'original-file');
});
test('already linked scans and scans claimed by another worker do not create records', async () => {
 for (const opts of [{ linked: true }, { claimed: false }]) {
  const s = harness('Lettre ordinaire de bienvenue.', opts); await s.api.processPendingEmailScans('scan'); assert.equal(s.records.length, 0);
 }
});
test('a failed link update rolls back document creation and leaves the scan retryable', async () => {
 const s = harness('Lettre ordinaire de bienvenue.', { saveFails: true }); const r = await s.api.processPendingEmailScans('scan');
 assert.equal(r.results[0].status, 'error'); assert.equal(s.records.length, 0); assert.equal(s.writes.at(-1).data.status, 'error');
});
test('sinistre links use the dossier id and older unattached documents remain openable', () => {
 const { load } = harness(''); const { getEmailScanRecordHref } = load('@/lib/scan-record-href');
 assert.equal(getEmailScanRecordHref({ courrierId: 'file-id', courrierType: 'sinistre', sinistreId: 'dossier-id' }), '/courriers/sinistres/dossier-id');
 assert.equal(getEmailScanRecordHref({ courrierId: 'file-id', courrierType: 'sinistre' }), '/courriers/file-id');
});

test('automatically filed marketing mail is retained and remains sendable', async () => {
 const s = harness('Offre commerciale promotion exceptionnelle remise de 50% sur nos produits, profitez de notre catalogue publicitaire.');
 const r = await s.api.processPendingEmailScans('scan');
 assert.equal(r.processed, 1);
 assert.equal(s.records[0].type, 'pub');
 assert.equal(s.records[0].expiresAt, null);
 assert.equal(s.records[0].data.conserve, true);
});

test('a previously imported source part reuses its existing dossier', async () => {
 const s = harness('Courrier administratif pour votre société.', { duplicate: true });
 const r = await s.api.processPendingEmailScans('scan');
 assert.equal(r.processed, 1);
 assert.equal(s.records.length, 0);
 assert.equal(s.writes.at(-1).data.courrierId, 'original-courrier');
});
