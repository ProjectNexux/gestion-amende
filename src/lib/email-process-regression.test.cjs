const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(output, { exports, require: (name) => dependencies[name] ?? {},
    Buffer, Date, console: { log() {} }, process: { env: {} } });
  return exports;
}
const classifier = load('document-classifier.ts');
const { harness } = require('./automatic-filing-test-helper.cjs');
function setup(text, options = {}) {
 const s = harness(text, { claimed: options.claim ?? true, saveFails: options.fail ?? false });
 return { ...s, created: s.records, updates: s.writes };
}

test('ordinary letter with a plate and amount is saved as a courrier, never a fine', async () => {
  const s = setup('Contrat de travail concernant le véhicule AB-123-CD, montant 450 euros, signé le 01/10/2026.');
  const result = await s.api.processPendingEmailScans();
  assert.equal(result.processed, 1);
  assert.equal(s.created[0].type, 'document');
  assert.equal(s.created[0].data.typeDetecte, 'Contrat de travail');
  assert.equal(s.updates.find((u) => u.data.courrierId).data.courrierId, 'courrier');
});

test('another worker holding the scan prevents duplicate document creation', async () => {
  const s = setup('Contrat de travail et ses annexes pour consultation.', { claim: false });
  await s.api.processPendingEmailScans();
  assert.equal(s.created.length, 0);
  assert.equal(s.updates.length, 0);
});

test('OCR errors do not stop the drain before the next batch', async () => {
  const s = setup('', { fail: true });
  const result = await s.api.drainPendingEmailScans();
  assert.equal(result.results.length, 1);
  const next = s.queries.find((q) => q.where.id?.notIn?.includes("scan"));
  assert.ok(next);
  assert.equal(result.results[0].status, 'error');
  assert.equal(next.where.id.notIn[0], 'scan');
});

test('automatic retries are bounded while a manual retry remains possible', async () => {
  const s = setup('Courrier de demande de renseignements complémentaires.');
  await s.api.processPendingEmailScans();
  const retry = s.queries[0].where.OR.find((condition) => condition.status === 'error');
  assert.equal(retry.retryCount.lt, 3);
  assert.equal(retry.updatedAt, undefined);
  const manual = setup('Courrier de demande de renseignements complémentaires.');
  await manual.api.processPendingEmailScans('scan');
  assert.equal(manual.queries[0].where.OR.find((condition) => condition.status === 'error').retryCount, undefined);
});

test('document classifier supports all received mail categories', () => {
  for (const [text, type] of [
    ['Avis de contravention : excès de vitesse', 'contravention'],
    ['Facture n°123 - montant HT 100 EUR, TVA 20 EUR, total TTC 120 EUR', 'facture'],
    ['Avis d’imposition taxe foncière', 'impot'],
    ['Appel de cotisations sociales URSSAF', 'mise_en_demeure'],
    ["Certificat d'immatriculation AB-123-CD", 'certificat_immatriculation'],
    ['Incident de paiement - relance', 'retard_paiement'],
    ['Contrat de travail AB-123-CD, montant 450 euros', 'inconnu'],
  ]) assert.equal(classifier.classifyDocument(text).type, type, text);
});


test('scan list preserves different mail types from the same split e-mail and collapses reimports only', () => {
  const { distinctScanImports } = load('scan-list.ts');
  const base = { societe: 'Test', fileName: 'packet_part-01-sur-2_p1-2.pdf', status: 'received' };
  const first = { ...base, messageId: 'mail-p1-2-aaaaaaaa' };
  const classified = { ...base, messageId: 'mail-p1-2-bbbbbbbb', status: 'created' };
  const other = { ...base, fileName: 'packet_part-02-sur-2_p3-4.pdf', messageId: 'mail-p3-4-cccccccc' };
  const rows = distinctScanImports([first, classified, other]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 'created');
  assert.equal(rows[1].messageId, other.messageId);
});
