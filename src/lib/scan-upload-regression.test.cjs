const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { File } = require('node:buffer');
const ts = require('typescript');

function setup(duplicate = false) {
  const saved = [];
  let ocrCalls = 0;
  const dependencies = {
    'next/server': { NextResponse: { json: (body, options) => Response.json(body, options) }, after: () => {} },
    '@/lib/prisma': { prisma: { emailScan: {
      findFirst: async () => duplicate ? { id: 'existing' } : null,
      create: async ({ data }) => { saved.push(data); return { id: 'new-scan' }; },
    } } },
    '@/lib/auth': { requireSociete: async () => 'Test', getUserId: async () => 'user' },
    '@/lib/server-ocr': { serverOcr: async () => { ocrCalls++; throw Error('Queue upload must not run OCR'); } },
    '@/lib/document-import': { fileHash: () => 'hash' },
  };
  const source = fs.readFileSync(path.join(__dirname, '../app/api/documents/import/route.ts'), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(output, { exports, require: (name) => dependencies[name] ?? {}, File, Buffer, Date });
  return { post: exports.POST, saved, get ocrCalls() { return ocrCalls; } };
}
function request(file) {
  return { formData: async () => new Map([['file', file], ['queue', 'true']]) };
}

test('bulk upload persists the original as received and does not wait for OCR', async () => {
  const s = setup();
  const result = await s.post(request(new File(['%PDF-example'], 'scan.pdf', { type: 'application/pdf' })));
  assert.equal(result.status, 201);
  assert.equal((await result.json()).status, 'received');
  assert.equal(s.saved[0].status, 'received');
  assert.equal(s.saved[0].origine, 'manuel');
  assert.equal(s.saved[0].fileData.toString(), '%PDF-example');
  assert.equal(s.ocrCalls, 0);
});

test('repeating an upload reports a duplicate without creating another scan', async () => {
  const s = setup(true);
  const result = await s.post(request(new File(['%PDF-example'], 'scan.pdf', { type: 'application/pdf' })));
  assert.equal((await result.json()).duplicateFile, true);
  assert.equal(s.saved.length, 0);
  assert.equal(s.ocrCalls, 0);
});

test('an invalid file is rejected independently', async () => {
  const s = setup();
  const result = await s.post(request(new File(['text'], 'scan.txt', { type: 'text/plain' })));
  assert.equal(result.status, 400);
  const valid = await s.post(request(new File(['%PDF-example'], 'next.pdf', { type: 'application/pdf' })));
  assert.equal(valid.status, 201);
  assert.equal(s.saved.length, 1);
});
