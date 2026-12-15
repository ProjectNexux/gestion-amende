const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./automatic-filing-test-helper.cjs');
const fullNotice = `AVIS DE CONTRAVENTION ANTAI
N° d'avis : 123456789012
Date de l'avis : 12/11/2026
Date de l'infraction : 08/11/2026
Heure de l'infraction : 14h32
Immatriculation : AB-123-CD
Nature : Excès de vitesse inférieur à 20 km/h
Lieu de l'infraction : A6 Lyon
Vitesse autorisée : 90 km/h
Vitesse constatée : 98 km/h
Vitesse retenue : 93 km/h
Amende forfaitaire minorée : 90 euros
Amende forfaitaire : 135 euros
Amende forfaitaire majorée : 375 euros
Retrait de 1 point
Date limite de paiement : 27/12/2026
N° de télépaiement : 33334444555566
Clé : 89`;
test('labelled PV values are read without confusing reduced amounts or speed thresholds', () => {
 const s = harness(''); const parsed = s.load('@/lib/fine-parser').parseFine(fullNotice);
 assert.equal(parsed.numAvis, '123456789012');
 assert.equal(parsed.dateReceptionAvis, '12/11/2026'); assert.equal(parsed.dateInfraction, '08/11/2026');
 assert.equal(parsed.heureInfraction, '14h32');
 assert.equal(parsed.vitesseAutorisee, 90); assert.equal(parsed.vitesseConstatee, 98); assert.equal(parsed.vitesseRetenue, 93);
 assert.equal(parsed.montantAmende, 135); assert.equal(parsed.montantMinore, 90); assert.equal(parsed.montantMajore, 375);
 assert.equal(parsed.pointsRetires, 1); assert.equal(parsed.dateLimitePaiement, '27/12/2026');
 assert.equal(parsed.numeroTelepaiement, '33334444555566'); assert.equal(parsed.cleTelepaiement, '89');
});
test('all supported PV fields survive analysis, database creation and scan metadata', async () => {
 const s = harness(fullNotice, { receivedAt: new Date("2026-11-18T10:00:00Z") }); const result = await s.api.processPendingEmailScans('scan');
 assert.equal(result.processed, 1, JSON.stringify(result));
 const fine = s.records.find((r) => r.kind === 'contravention');
 for (const [key, value] of Object.entries({ dateReceptionAvis: '18/11/2026', heureInfraction: '14h32', vitesseConstatee: 98, vitesseAutorisee: 90, pointsRetires: 1, numAvis: '123456789012', montantAmende: 135 })) assert.equal(fine[key], value, key);
 const metadata = s.writes.find((w) => w.data.parsedData)?.data.parsedData;
 const extra = s.load('@/lib/fine-fields').fineExtras(metadata);
 assert.equal(extra.dateAvis, '12/11/2026'); assert.equal(extra.dateReceptionAvis, '18/11/2026'); assert.equal(extra.vitesseRetenue, 93); assert.equal(extra.montantMinore, 90); assert.equal(extra.montantMajore, 375); assert.equal(extra.numeroTelepaiement, '33334444555566');
});
test('unknown fields remain unknown instead of taking notice dates, phone numbers or generic speeds', async () => {
 const text = "AVIS DE CONTRAVENTION ANTAI\nDate de l’avis : 12/11/2026\nAccueil téléphone 0123456789 ouvert à 09h30\nInformation générale : seuil de 20 km/h.\nImmatriculation AB-123-CD";
 const s = harness(text); const parsed = s.load('@/lib/fine-parser').parseFine(text);
 assert.equal(parsed.dateInfraction, undefined); assert.equal(parsed.numAvis, undefined); assert.equal(parsed.heureInfraction, undefined);
 assert.equal(parsed.vitesseAutorisee, undefined); assert.equal(parsed.vitesseConstatee, undefined); assert.equal(parsed.pointsRetires, undefined);
 await s.api.processPendingEmailScans('scan'); assert.equal(s.records[0].pointsRetires, null);
});
test('an explicit zero-point notice remains zero and payment references are not notice numbers', () => {
 const s = harness(''); const parsed = s.load('@/lib/fine-parser').parseFine("AVIS DE CONTRAVENTION\nAucun retrait de point\nTélépaiement : 12345678901234\nClé : 12");
 assert.equal(parsed.pointsRetires, 0); assert.equal(parsed.numAvis, undefined); assert.equal(parsed.numeroTelepaiement, '12345678901234');
});
test('PDF text presented on one line keeps the notice number separate from following labels', () => {
 const { load } = harness(''); const p = load('@/lib/fine-parser').parseFine(fullNotice.replace(/\n/g, ' '));
 assert.equal(p.numAvis, '123456789012'); assert.equal(p.vitesseAutorisee, 90); assert.equal(p.montantAmende, 135);
});
module.exports = { fullNotice };

test('PDF annexes are not split just because a notice exceeds two pages', () => {
 const { load } = harness(''); const { computePdfRanges } = load('@/lib/email-scan');
 const pages = ['AVIS DE CONTRAVENTION ' + 'identification '.repeat(20), 'Modalités de paiement ' + 'information '.repeat(20), 'Annexe : vitesse retenue 93 km/h'];
 assert.equal(JSON.stringify(computePdfRanges(pages)), JSON.stringify([{ from: 1, to: 3 }]));
});

test('ANTAI boxed layout retains notice, observation time, detailed offence and explicitly printed deadline', () => {
 const { load } = harness(''); const p = load('@/lib/fine-parser').parseFine(`Numéro de l'avis
de contravention ;
6123456789
Date de l'avis de
contravention
10/11/2026
DESCRIPTION DE L'INFRACTION
CIRCULATION D'UN VEHICULE NON AUTORISE SUR UNE VOIE
RESERVEE AUX VEHICULES DE TRANSPORT EN COMMUN.
- Prévue par Art. R. 412-7
Date / heure de constatation : le 04/11/2026 à 12h00
Lieu : 142 AVENUE DU GENERAL LECLERC
. PARIS (14) - 75
Immatriculation : AB-123-CD
Le montant de l'amende forfaitaire prévue pour cette infraction s'élève à : 135 €
Si vous ne payez pas ou ne contestez pas dans les 45 jours à compter du
10/11/2026, le montant de votre amende sera majoré.`);
 assert.equal(p.numAvis, '6123456789'); assert.equal(p.dateAvis, '10/11/2026'); assert.equal(p.dateInfraction, '04/11/2026'); assert.equal(p.heureInfraction, '12h00'); assert.equal(p.montantAmende, 135); assert.equal(p.dateLimitePaiement, '25/12/2026'); assert.match(p.natureInfraction, /TRANSPORT EN COMMUN/); assert.match(p.lieuInfraction, /PARIS/);
});
