const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exportsForTest = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/document-save-error.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: exportsForTest, Error });
const { documentSaveError } = exportsForTest;
test('database disk exhaustion explains the block and preserves the original scan', () => {
 const result = documentSaveError(new Error('ConnectorError PostgresError code: "53100" could not extend file base/5/17670: No space left on device'), 'fallback');
 assert.equal(result.status, 507);
 assert.equal(result.code, 'DATABASE_STORAGE_FULL');
 assert.match(result.error, /scan d’origine est conservé/);
 assert.doesNotMatch(result.error, /base\/5|prisma|ConnectorError/);
});
test('other database errors do not expose infrastructure details', () => {
 const result = documentSaveError(new Error('Invalid prisma.courrier.create invocation secret-internal-detail'), 'Enregistrement indisponible.');
 assert.equal(result.status, 500);
 assert.equal(result.error, 'Enregistrement indisponible.');
});
