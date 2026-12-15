const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, mocks = {}) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(js, { exports, require: (name) => { assert.ok(name in mocks, name); return mocks[name]; }, Date, console: {error(){}} });
  return exports;
}
const access = load('src/lib/client-document-access.ts');
const sharing = load('src/lib/fine-transmission.ts');
function matches(doc, filter) {
  return doc.visibleClient === filter.visibleClient && filter.OR.some((part) =>
    part.societesDestinataires.has ? doc.societesDestinataires.includes(part.societesDestinataires.has)
      : doc.societesDestinataires.length === 0 && doc.societe === part.societe);
}
function setup(kind, { forbiddenTarget = false, missingSource = false, mailFails = false } = {}) {
  const writes = [], emails = [];
  const source = { data: {}, societe: 'Maison', visibleClient: false, fileName: 'Document.pdf', numDossier: 'D001', transmissionClient: null };
  const model = { findFirst: async () => missingSource ? null : source, findMany: async () => [], update: async (args) => { writes.push(args); }, updateMany: async () => ({count:1}) };
  const notifications = load('src/app/courriers/actions.ts', {
    '@/lib/fine-attachment': { getFineAttachment: async () => ({ filename: 'PV-original.pdf', content: 'original-bytes', contentType: 'application/pdf' }) },
    '@/lib/prisma': { prisma: {
      courrier: model,
      user: { findMany: async ({ where }) => {
        const users = [{ id: 'a', prenom: 'A', nom: 'A', email: 'a@example.com', isActive: true, societe: { nom: 'A' } },
          { id: 'b', prenom: 'B', nom: 'B', email: 'b@example.com', isActive: true, societe: { nom: 'B' } },
          { id: 'other', email: 'other@example.com', isActive: true, societe: { nom: 'Other' } },
          { id: 'disabled', email: 'disabled@example.com', isActive: false, societe: { nom: 'A' } }];
        return users.filter((u) => where.id.in.includes(u.id) && where.societe.nom.in.includes(u.societe.nom) && u.isActive === where.isActive);
      } },
    } },
    '@prisma/client': { Prisma: {} },
    '@/lib/auth': { isAdminSession: async () => true, getSociete: async () => 'A' },
    'next/cache': { revalidatePath() {} },
    'next/navigation': { notFound() { throw Error('denied'); } },
    '@/lib/org-scope': { getVisibleSocieteFilter: async () => ({ societe: { in: ['Maison', 'A', 'B'] } }), isSocieteVisible: async () => !forbiddenTarget },
    '@/lib/client-document-access': access,
    '@/lib/user-invitation-email': { sendDocumentTransmissionEmail: async (email) => { emails.push(email); if (mailFails) throw Error('mail failure'); } },
  });
  if (kind === 'courrier') return { run: notifications.transmitCourrierToClientAction, writes, emails };
  const actions = load('src/app/contraventions/actions.ts', {
    '@/lib/fine-transmission': sharing,
    '@/lib/prisma': { prisma: { contravention: model, $transaction: async fn => fn({ $executeRaw: async()=>1, contravention:model }) } },
    '@prisma/client': { Prisma: {} },
    '@/lib/auth': { isAdminSession: async () => true },
    '@/lib/org-scope': { getVisibleSocieteFilter: async () => ({ societe: { in: ['Maison', 'A', 'B'] } }), isSocieteVisible: async () => !forbiddenTarget },
    '@/lib/client-document-access': access,
    'next/cache': { revalidatePath() {} },
    'next/navigation': { notFound() { throw Error('denied'); } },
    '@/app/courriers/actions': notifications,
  });
  return { run: actions.transmitContraventionToClientAction, writes, emails };
}

test('one document is accessible to all selected companies and unavailable to others', () => {
  const doc = { societe: 'A', societesDestinataires: ['A', 'B'], visibleClient: true };
  assert.ok(matches(doc, access.clientDocumentFilter('A')));
  assert.ok(matches(doc, access.clientDocumentFilter('B')));
  assert.equal(matches(doc, access.clientDocumentFilter('Other')), false);
  doc.societesDestinataires = ['B'];
  assert.equal(matches(doc, access.clientDocumentFilter('A')), false);
  doc.visibleClient = false;
  assert.equal(matches(doc, access.clientDocumentFilter('B')), false);
});
test('historical single-company transmissions remain accessible only to their company', () => {
  const doc = { societe: 'A', societesDestinataires: [], visibleClient: true };
  assert.ok(matches(doc, access.clientDocumentFilter('A')));
  assert.equal(matches(doc, access.clientDocumentFilter('B')), false);
});
for (const kind of ['courrier', 'contravention']) {
  test(`${kind}: multi-company transmission updates the original once and deduplicates companies`, async () => {
    const { run, writes, emails } = setup(kind);
    await run('original-id', ['A', 'B', 'A'], { notifyByEmail: true, recipientUserIds: ['a', 'b', 'other', 'disabled'] });
    assert.equal(writes.length, 1);
    assert.equal(writes[0].where.id, 'original-id');
    assert.equal(JSON.stringify(writes[0].data.societesDestinataires), '["A","B"]');
    assert.equal(writes[0].data.visibleClient, true);
    assert.equal(emails.length, 2);
    assert.equal(emails[0].societeName, 'A');
    assert.equal(emails[1].societeName, 'B');
    if (kind === 'contravention') { assert.equal(emails[0].attachment.filename, 'PV-original.pdf'); assert.equal(emails[1].attachment.content, 'original-bytes'); } else assert.equal(emails[0].attachment, undefined);
  });
  test(`${kind}: rejects empty, unauthorized and missing-source transmissions without sending`, async () => {
    for (const [options, targets] of [[{}, []], [{ forbiddenTarget: true }, ['A']], [{ missingSource: true }, ['A']]]) {
      const { run, writes, emails } = setup(kind, options);
      if (kind === 'contravention') assert.equal((await run('id', targets, { notifyByEmail: true, recipientUserIds: ['a'] })).success, false);
      else await assert.rejects(run('id', targets, { notifyByEmail: true, recipientUserIds: ['a'] }));
      assert.equal(writes.length, 0);
      assert.equal(emails.length, 0);
    }
  });
  test(`${kind}: email failures do not prevent document access for selected companies`, async () => {
    const { run, writes, emails } = setup(kind, { mailFails: true });
    await run('id', ['A', 'B'], { notifyByEmail: true, recipientUserIds: ['a', 'b'] });
    assert.equal(writes.length, 1);
    assert.equal(emails.length, 2);
  });
}
