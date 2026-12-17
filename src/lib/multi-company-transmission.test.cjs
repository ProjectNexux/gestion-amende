const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, mocks = {}) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(js, { exports, require: (name) => { assert.ok(name in mocks, name); return mocks[name]; }, Date, Intl, console: {error(){}} });
  return exports;
}
const access = load('src/lib/client-document-access.ts');
const sharing = load('src/lib/fine-transmission.ts', {
  '@/lib/fine-delivery-status': load('src/lib/fine-delivery-status.ts'),
});
function matches(doc, filter) {
  return doc.visibleClient === filter.visibleClient && filter.OR.some((part) =>
    part.societesDestinataires.has ? doc.societesDestinataires.includes(part.societesDestinataires.has)
      : doc.societesDestinataires.length === 0 && doc.societe === part.societe);
}
function setup(kind, { forbiddenTarget = false, missingSource = false, mailFails = false } = {}) {
  const writes = [], queued = [], emails = [];
  const due = mailFails ? '01/01/2020' : '01/01/2099';
  const source = { data: {echeance:due,reference:'REF'}, type:'facture', societe: 'Maison', visibleClient: false, fileName: 'Document.pdf', numDossier: 'D001', dateLimitePaiement:due, transmissionClient: null };
  const model = { findFirst: async () => missingSource ? null : source, findMany: async () => [], update: async args => { writes.push(args);return source; }, updateMany: async args => {writes.push(args);return {count:1}} };
  const tx = {courrier:model,contravention:model,$executeRaw:async()=>1,user:{findMany:async ({where}) => {
    assert.equal(where.societe.organizationId,'org');
    const users = [{ id:'a',societe:{nom:'A'},isActive:true },{ id:'b',societe:{nom:'B'},isActive:true },
      { id:'other',societe:{nom:'Other'},isActive:true },{ id:'disabled',societe:{nom:'A'},isActive:false }];
    return users.filter(u=>where.id.in.includes(u.id) && where.societe.nom.in.includes(u.societe.nom) && u.isActive===where.isActive);
  }}};
  let committed = false;
  const prisma={...tx,$transaction:async fn=>{const result=await fn(tx);committed=true;return result}};
  const individual = load('src/lib/centre/individual.ts', {
    '@/lib/auth':{getUserId:async()=>'actor'}, '@/lib/prisma':{prisma},
    '@/lib/org-scope':{requireOrganizationId:async()=>'org'},
    '@/lib/courriers':load('src/lib/courriers.ts',{'@/lib/payments/beneficiaries':{}}), './rules':load('src/lib/centre/rules.ts'),
    './outbox':{
      enqueue:async(client,org,actor,rows)=>{
        assert.equal(client,tx);assert.equal(org,'org');assert.equal(actor,'actor');assert.equal(writes.length,1);assert.equal(committed,false);
        queued.push(...rows); return {missing:[],pending:rows.map(d=>({immediate:d.urgent,docs:[d]}))};
      },
      dispatch:async alerts=>{
        assert.equal(committed,true);emails.push(...alerts);
        return {sent:0,failed:alerts.length};
      }
    }
  });
  const notifications = load('src/app/courriers/actions.ts', {
    '@/lib/scan-file-name': load('src/lib/scan-file-name.ts', {
      '@/lib/fine-file-name': load('src/lib/fine-file-name.ts'),
    }),
    '@/lib/centre/individual': individual,
    '@/lib/prisma': { prisma },
    '@prisma/client': { Prisma: {} },
    '@/lib/auth': { isAdminSession: async () => true, getSociete: async () => 'A' },
    'next/cache': { revalidatePath() {} },
    'next/navigation': { notFound() { throw Error('denied'); } },
    '@/lib/org-scope': { getVisibleSocieteFilter: async () => ({ societe: { in: ['Maison', 'A', 'B'] } }), isSocieteVisible: async () => !forbiddenTarget },
    '@/lib/client-document-access': access,
  });
  if (kind === 'courrier') return { run: notifications.transmitCourrierToClientAction, writes, emails, queued };
  const actions = load('src/app/contraventions/actions.ts', {
    '@/lib/fine-transmission': sharing,
    '@/lib/prisma': { prisma },
    '@prisma/client': { Prisma: {} },
    '@/lib/auth': { isAdminSession: async () => true },
    '@/lib/org-scope': { getVisibleSocieteFilter: async () => ({ societe: { in: ['Maison', 'A', 'B'] } }), isSocieteVisible: async () => !forbiddenTarget },
    '@/lib/client-document-access': access,
    'next/cache': { revalidatePath() {} },
    'next/navigation': { notFound() { throw Error('denied'); } },
    '@/lib/centre/individual': individual,
  });
  return { run: actions.transmitContraventionToClientAction, writes, emails, queued };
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
test('visibility alone grants no access, even to the assigned company', () => {
  const doc = { societe: 'A', societesDestinataires: [], visibleClient: true };
  assert.equal(matches(doc, access.clientDocumentFilter('A')),false);
  assert.equal(matches(doc, access.clientDocumentFilter('B')), false);
});
for (const kind of ['courrier', 'contravention']) {
  test(`${kind}: multi-company transmission updates the original once and deduplicates companies`, async () => {
    const { run, writes, emails, queued } = setup(kind);
    await run('original-id', ['A', 'B', 'A'], { notifyByEmail: true, recipientUserIds: ['a', 'b', 'other', 'disabled'] });
    assert.equal(writes.length, 1);
    assert.equal(writes[0].where.id, 'original-id');
    assert.equal(JSON.stringify(writes[0].data.societesDestinataires), '["A","B"]');
    assert.equal(writes[0].data.visibleClient, true);
    assert.deepEqual(queued.map(n=>n.company),['A','B']);
    assert.ok(queued.every(n=>n.id==='original-id'&&!n.urgent&&!n.attachment));
    assert.equal(emails.length,0);
  });
  test(kind+': no email without consent and no widening of existing user selections',async()=>{
    for(const [opts,names] of [[{},[]],[{notifyByEmail:false},[]],[{notifyByEmail:true},['A','B']],[{notifyByEmail:true,recipientUserIds:['disabled','other','b']},['B']]]){
      const {run,queued,emails,writes}=setup(kind);
      await run('id',['A','B'],opts);
      assert.equal(writes.length,1);assert.deepEqual(queued.map(d=>d.company),names);assert.equal(emails.length,0);
    }
  });
  test(`${kind}: rejects empty, unauthorized and missing-source transmissions without sending`, async () => {
    for (const [options, targets] of [[{}, []], [{ forbiddenTarget: true }, ['A']], [{ missingSource: true }, ['A']]]) {
      const { run, writes, emails, queued } = setup(kind, options);
      if (kind === 'contravention') assert.equal((await run('id', targets, { notifyByEmail: true, recipientUserIds: ['a'] })).success, false);
      else await assert.rejects(run('id', targets, { notifyByEmail: true, recipientUserIds: ['a'] }));
      assert.equal(writes.length, 0);assert.equal(queued.length,0);
      assert.equal(emails.length, 0);
    }
  });
  test(`${kind}: email failures do not prevent document access for selected companies`, async () => {
    const { run, writes, emails, queued } = setup(kind, { mailFails: true });
    const result = await run('id', ['A', 'B'], { notifyByEmail: true, recipientUserIds: ['a', 'b'] });
    assert.match(result.notificationWarning,/urgent non confirmé/);
    assert.equal(writes.length, 1);
    assert.equal(emails.length, 2);
  });
}
