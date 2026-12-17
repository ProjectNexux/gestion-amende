const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadActions({ role = 'owner', emailFails = false, member, existingUser = null } = {}) {
  const calls = [];
  const prisma = {
    user: { findUnique: async () => existingUser, update: async () => calls.push('user-update') },
    organization: { findUnique: async () => ({ name: 'Test' }) },
    organizationInvitation: {
      findFirst: async () => null,
      create: async ({ data }) => { calls.push(data); },
    },
    organizationMember: {
      findFirst: async () => member,
      update: async () => calls.push('member-update'),
    },
  };
  const mocks = {
    '@/lib/prisma': { prisma },
    'next/cache': { revalidatePath() {} },
    'next/navigation': { redirect() { throw Error('redirect'); }, notFound() { throw Error('denied'); } },
    '@/lib/auth': { isAdminSession: async () => true, getUserId: async () => 'me' },
    '@/lib/org-scope': {
      getCurrentOrganizationId: async () => 'org-1', getCurrentOrgRole: async () => role,
      logOrganizationActivity: async () => {},
    },
    '@/lib/societe-setup': { generateSetupToken: () => 'random-token', setupTokenExpiryDate: () => new Date(Date.now() + 604800000) },
    '@/lib/organization-invitation-email': { sendOrganizationInvitationEmail: async () => { if (emailFails) throw Error('mail unavailable'); } },
  };
  const source = fs.readFileSync('src/app/organisation/actions.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, require: (name) => { assert.ok(mocks[name], name); return mocks[name]; }, process: { env: {} }, Date });
  return { actions: exports, calls };
}

function invitation(role = 'admin') {
  const fd = new FormData();
  fd.set('email', ' Person@Example.com ');
  fd.set('orgRole', role);
  return fd;
}

test('invitation creates an administrator in the current organization and returns a share link', async () => {
  const { actions, calls } = loadActions();
  const result = await actions.inviteOrganizationMemberAction({}, invitation());
  assert.equal(result.emailSent, true);
  assert.equal(result.setupUrl, 'https://gestion-amende.vercel.app/organisation-setup/random-token');
  assert.equal(calls[0].organizationId, 'org-1');
  assert.equal(calls[0].email, 'person@example.com');
  assert.equal(calls[0].orgRole, 'admin');
});

test('email failure preserves the usable invitation link', async () => {
  const { actions } = loadActions({ emailFails: true });
  const result = await actions.inviteOrganizationMemberAction({}, invitation());
  assert.equal(result.ok, true);
  assert.equal(result.emailSent, false);
  assert.ok(result.setupUrl);
});

test('collaborators cannot invite and owner privileges cannot be granted through the form', async () => {
  const { actions, calls } = loadActions({ role: 'collaborator' });
  await assert.rejects(actions.inviteOrganizationMemberAction({}, invitation()), /denied/);
  assert.equal(calls.length, 0);
  const owner = loadActions();
  assert.ok((await owner.actions.inviteOrganizationMemberAction({}, invitation('owner'))).error);
  assert.equal(owner.calls.length, 0);
});

test('members cannot disable themselves or change the owner role', async () => {
  for (const member of [{ userId: 'me', orgRole: 'admin' }, { userId: 'owner', orgRole: 'owner' }]) {
    const { actions, calls } = loadActions({ member });
    await assert.rejects(actions.toggleMemberDisabledAction('member', true), /denied/);
    await assert.rejects(actions.setMemberRoleAction('member', 'collaborator'), /denied/);
    assert.equal(calls.length, 0);
  }
});

test('an existing email can be invited again without changing the existing account', async () => {
  const { actions, calls } = loadActions({ existingUser: { id: 'existing' } });
  assert.equal((await actions.inviteOrganizationMemberAction({}, invitation())).ok, true);
  assert.equal(calls.length, 1);
});

function loadModule(file, mocks) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, require: (name) => { assert.ok(mocks[name], name); return mocks[name]; }, process: { env: {} }, Date });
  return exports;
}

function sharedSpace() {
  let currentUser = 'owner';
  const members = {
    owner: { organizationId: 'shared-org', orgRole: 'owner', disabledAt: null },
    invited: { organizationId: 'shared-org', orgRole: 'admin', disabledAt: null },
    outsider: { organizationId: 'other-org', orgRole: 'owner', disabledAt: null },
  };
  const companies = [
    { nom: 'Maison', organizationId: 'shared-org' },
    { nom: 'Client A', organizationId: 'shared-org' },
    { nom: 'Autre organisation', organizationId: 'other-org' },
  ];
  const scope = loadModule('src/lib/org-scope.ts', {
    '@/lib/operational-scope': loadModule('src/lib/operational-scope.ts', {}),
    react: require('react'),
    'next/headers': { cookies: async () => ({ get: () => null }) },
    '@/lib/auth': { isAdminSession: async () => true, getUserId: async () => currentUser, getSociete: async () => 'Maison' },
    '@/lib/prisma': { prisma: {
      organizationMember: { findUnique: async ({ where }) => members[where.userId] ?? null },
      societe: {
        findMany: async ({ where }) => companies.filter((c) => c.organizationId === where.organizationId),
        findUnique: async ({ where }) => companies.find((c) => c.nom === where.nom),
      },
    } },
  });
  return { scope, members, setUser: (id) => { currentUser = id; } };
}

test('two accounts see the same existing records and each other’s additions and edits', async () => {
  const { scope, setUser } = sharedSpace();
  const records = [{ id: 'existing', societe: 'Client A', title: 'Dossier existant' }];
  async function visible() {
    const filter = await scope.getVisibleSocieteFilter();
    return records.filter((r) => typeof filter.societe === 'string' ? r.societe === filter.societe : filter.societe.in.includes(r.societe));
  }
  const ownerFilter = JSON.stringify(await scope.getVisibleSocieteFilter());
  setUser('invited');
  assert.equal(JSON.stringify(await scope.getVisibleSocieteFilter()), ownerFilter);
  assert.equal((await visible())[0].id, 'existing');
  records.push({ id: 'invited-upload', societe: 'Maison', title: 'Scan ajouté par l’invité' });
  setUser('owner');
  assert.equal((await visible()).length, 2);
  records[0].title = 'Modifié par le propriétaire';
  setUser('invited');
  assert.equal((await visible())[0].title, 'Modifié par le propriétaire');
  records[0].title = 'Modifié par l’invité';
  setUser('owner');
  assert.equal((await visible())[0].title, 'Modifié par l’invité');
  setUser('outsider');
  assert.equal((await visible()).length, 0);
  assert.equal(await scope.isSocieteVisible('Maison'), false);
});

test('disabled and missing memberships cannot access the shared space', async () => {
  const { scope, members, setUser } = sharedSpace();
  members.invited.disabledAt = new Date();
  for (const id of ['invited', 'missing']) {
    setUser(id);
    assert.equal(await scope.getCurrentOrganizationId(), null);
    assert.equal((await scope.getVisibleSocieteFilter()).societe, '__aucune__');
    assert.equal(await scope.isSocieteVisible('Maison'), false);
  }
});

function setupActions({ expired = false, consumed = false, claimCount = 1, existingUsers = [] } = {}) {
  const created = [];
  const invitation = { id: 'invite', email: 'invite@example.com', organizationId: 'shared-org', orgRole: 'admin', acceptedAt: consumed ? new Date() : null, expiresAt: new Date(Date.now() + (expired ? -1000 : 60000)) };
  const actions = loadModule('src/app/organisation-setup/[token]/actions.ts', {
    'next/navigation': { redirect: (url) => { throw Error(url); }, notFound: () => { throw Error('denied'); } },
    '@/lib/password': { hashPassword: () => 'password-hash', verifyPassword: (password, hash) => password === hash },
    '@/lib/org-scope': { logOrganizationActivity: async () => {} },
    '@/lib/prisma': { prisma: {
      organizationInvitation: { findUnique: async () => invitation },
      user: { findMany: async () => existingUsers },
      societe: { findFirst: async ({ where }) => { assert.equal(where.organizationId, 'shared-org'); return { id: 'existing-home' }; } },
      $transaction: async (fn) => fn({
        organizationInvitation: { updateMany: async ({ where }) => { assert.equal(where.acceptedAt, null); assert.equal(where.token, 'token'); return { count: claimCount }; } },
        user: { create: async ({ data }) => { created.push(data); } },
      }),
    } },
  });
  const fd = new FormData();
  for (const [key, value] of Object.entries({ prenom: 'Test', nom: 'Invité', password: 'long-password', confirmation: 'long-password' })) fd.set(key, value);
  return { run: () => actions.acceptOrganizationInvitationAction('token', fd), created };
}

test('accepting an invitation joins the existing organization and home company with full access', async () => {
  const { run, created } = setupActions();
  await assert.rejects(run(), /\/login\?setup=1/);
  assert.equal(created.length, 1);
  assert.equal(created[0].societeId, 'existing-home');
  assert.equal(created[0].role, 'admin');
  assert.equal(created[0].organizationMember.create.organizationId, 'shared-org');
  assert.equal(created[0].organizationMember.create.orgRole, 'admin');
});

test('expired, already accepted and concurrently consumed links cannot create an account', async () => {
  for (const [options, destination] of [
    [{ expired: true }, '/organisation-setup/token'],
    [{ consumed: true }, '/login?setup=1'],
    [{ claimCount: 0 }, '/organisation-setup/token'],
  ]) {
    const { run, created } = setupActions(options);
    await assert.rejects(run(), (error) => error.message === destination);
    assert.equal(created.length, 0);
  }
});


test('accepting a reused email creates a new membership without modifying the existing account', async () => {
  const { run, created } = setupActions({ existingUsers: [{ passwordHash: 'other-password' }] });
  await assert.rejects(run(), /login/);
  assert.equal(created.length, 1);
  assert.equal(created[0].email, 'invite@example.com');
});

test('a reused email requires a distinct password to identify the correct account', async () => {
  const { run, created } = setupActions({ existingUsers: [{ passwordHash: 'long-password' }] });
  await assert.rejects(run(), /password-used/);
  assert.equal(created.length, 0);
});

function loginWithAccounts(accounts, password) {
  const cookieValues = {};
  const actions = loadModule('src/lib/auth.ts', {
    '@/lib/support/session': { startWorkspaceSession: async (id, individual) => {assert.ok(individual);cookieValues.boundId=id} },
    'next/headers': {
      cookies: async () => ({ set: (key, value) => { cookieValues[key] = value; } }),
      headers: async () => ({ get: () => null }),
    },
    'next/navigation': { redirect: (url) => { const error = Error(url); error.redirect = true; throw error; } },
    'next/dist/client/components/redirect-error': { isRedirectError: (error) => error.redirect === true },
    '@/lib/password': { verifyPassword: (password, hash) => password === hash },
    '@/lib/prisma': { prisma: {
      user: { findMany: async ({ where }) => { assert.equal(where.email.mode, 'insensitive'); return accounts; }, update: async () => {} },
      societeAudit: { create: async () => {} },
    } },
  });
  const fd = new FormData(); fd.set('nom', 'Same@Example.com'); fd.set('code', password);
  return { run: () => actions.loginAction(fd), cookieValues };
}

function account(id, passwordHash, disabled = false) {
  return { id, passwordHash, isActive: true, role: 'admin', prenom: 'Test', nom: id, societeId: 'home',
    societe: { nom: 'Maison', archivedAt: null, disabledAt: null, activatedAt: new Date() },
    organizationMember: { disabledAt: disabled ? new Date() : null } };
}

test('email login selects the account by its password rather than the first matching email', async () => {
  const accounts = [account('first', 'first-password'), account('second', 'second-password')];
  for (const [password, expected] of [['first-password', 'first'], ['second-password', 'second']]) {
    const { run, cookieValues } = loginWithAccounts(accounts, password);
    await assert.rejects(run(), (error) => error.message === '/');
    assert.equal(cookieValues.userId, expected);assert.equal(cookieValues.boundId, expected);
  }
});

test('email login rejects disabled accounts, incorrect passwords and ambiguous credentials', async () => {
  for (const [accounts, password] of [
    [[account('disabled', 'password', true)], 'password'],
    [[account('first', 'password')], 'incorrect'],
    [[account('first', 'password'), account('second', 'password')], 'password'],
  ]) {
    const { run, cookieValues } = loginWithAccounts(accounts, password);
    await assert.rejects(run(), /login\?error=1/);
    assert.equal(cookieValues.userId, undefined);
  }
});
