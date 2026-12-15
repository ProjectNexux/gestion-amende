const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function harness(text, { claimed = true, ocrFails = false, saveFails = false, linked = false, duplicate = false, receivedAt = new Date() } = {}) {
  const writes = [], mails = [], records = [], queries = [];
  const row = { id: 'scan', societe: 'Maison', fileName: 'scan.pdf', fileMime: 'application/pdf', fileSize: 100, receivedAt, messageId: 'mail-part-aaaaaaaa', fileHash: 'hash', ocrText: null };
  const db = {
    emailScan: {
      findMany: async (query) => { queries.push(query); return query.select?.id ? (query.where.id?.notIn?.includes('scan') ? [] : [row]) : [{ ...row, origine: 'email' }]; },
      findUnique: async () => ({ courrierId: linked ? 'existing' : null, contraventionId: null }),
      findFirst: async () => duplicate ? { courrierId: "original-courrier", contraventionId: null } : null,
      updateMany: async () => ({ count: claimed ? 1 : 0 }),
      update: async (args) => { writes.push(args); if (saveFails && args.data.courrierId) throw Error('save failed'); },
    },
    societe: { findUnique: async () => ({ nom: 'Maison' }) },
    vehicule: { findMany: async () => [], findFirst: async () => null },
    courrier: { create: async ({ data }) => { records.push({ kind: 'courrier', ...data }); return { id: 'courrier' }; } },
    contravention: { findFirst: async () => null, create: async ({ data }) => { records.push({ kind: 'contravention', ...data }); return { id: 'fine' }; } },
    sinistre: { findFirst: async () => null, create: async ({ data }) => { records.push({ kind: 'sinistre', ...data }); return { id: 'sinistre-id' }; } },
    sinistreHistorique: { create: async () => {} },
    $executeRaw: async () => 1,
    $queryRaw: async () => [{ fileData: Buffer.from('original-file') }],
    $transaction: async (fn) => { const length = records.length; try { return await fn(db); } catch (e) { records.splice(length); throw e; } },
  };
  const cache = {};
  function load(name) {
    if (name === '@/lib/prisma') return { prisma: db };
    if (name === '@/lib/server-ocr') return { serverOcr: async () => { if (ocrFails) throw Error('OCR'); return text; } };
    if (name === '@/lib/comptabilite-forward') return { forwardComptabiliteDocument: async () => { mails.push('sent'); } };
    if (!name.startsWith('@/lib/')) return require(name);
    if (cache[name]) return cache[name];
    const file = path.join('src/lib', name.slice('@/lib/'.length) + '.ts');
    const exports = {}; cache[name] = exports;
    const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInNewContext(js, { exports, require: load, Buffer, Date, console: { log() {}, error() {} }, process: { env: {} } });
    return exports;
  }
  return { api: load('@/lib/email-process'), load, writes, records, mails, queries };
}

module.exports = { harness };
