const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const path = require("node:path");

// Only fixture-backed reads are available to these server components.
function fixture() {
  const scope = { societe: { in: ["Demo"] } };
  const date = new Date();
  const fines = Array.from({ length: 10 }, (_, i) => ({
    id: String(i), societe: "Demo", numDossier: "PV-" + i, createdAt: date,
    dateLimitePaiement: "01/01/2020", statutPaiement: "En attente", montantAmende: 10,
    visibleClient: i === 0, societesDestinataires: i === 1 ? ["Demo"] : [],
  }));
  const mail = ["facture", "impot", "facture", "sinistre"].map((type, i) => ({
    type, id: "c" + i, societe: "Demo", receivedAt: date, fileName: "test.pdf",
    fileMime: "application/pdf", data: { statut: i === 0 ? "Traité" : "En cours" },
  }));
  const scans = Array.from({ length: 54 }, (_, i) => ({
    messageId: String(i), status: i < 50 ? "created" : "received", fileName: "test.pdf", societe: "Demo",
  }));
  scans.push({ ...scans[52], messageId: "52-12345678" });
  const scoped = result => ({ where }) => {
    assert.deepEqual(where.societe, scope.societe);
    return result;
  };
  const prisma = {
    contravention: { findMany: q => scoped(q.where.id ? fines.slice(0, 2) : fines)(q) },
    courrier: { findMany: scoped(mail) },
    societe: { findMany: () => [{ nom: "Demo" }] },
    sinistre: { count: scoped(7) },
    emailScan: { findMany: q => scoped(q.distinct
      ? ["0", "1"].map(contraventionId => ({ contraventionId, receivedAt: date, fileMime: "application/pdf" }))
      : q.select.messageId ? scans : q.select.id && q.where.status?.not === "bundle_original"
        ? [
            ...scans.slice(0, 54).map((_, i) => ({ id: "s" + i, contraventionId: i < 50 ? "1" : null, courrierId: null })),
            { id: "s54", contraventionId: null, courrierId: "c1" },
            { id: "s55", contraventionId: null, courrierId: "c1" },
          ] : [])(q) },
  };
  const mocks = {
    "@/lib/prisma": { prisma },
    "@/lib/centre/load": { loadCentre: async () => ({rows: Array.from({length: 5}, (_,i) => ({
      id: "s"+i, kind: i===0 ? "courrier" : "scan", ref: "R"+i, active: true, company:"Demo", complete:true,
      method:"siret", received: new Date(date.getTime()-(i<2?0:86400000)).toISOString(),
    }))}) },
    "@/lib/auth": { requireSociete: () => "Demo", isAdminSession: () => true, getUserId: () => null },
    "@/lib/org-scope": { getVisibleSocieteFilter: () => scope },
    "@/lib/utils": { fmtMoneyCents: String, fmtDateTime: String },
    "@/lib/payments/beneficiaries": {},
    "@/components/ui/Badge": { Badge: "Badge", documentTypeTone: String },
    "react/jsx-runtime": require("react/jsx-runtime"),
  };
  function load(name) {
    if (mocks[name]) return mocks[name];
    if (!name.startsWith("@/lib/") && !name.endsWith(".tsx")) {
      return new Proxy({}, { get: (_, prop) => String(prop) });
    }
    const file = path.join(__dirname, "..", name.slice(2) + (name.endsWith(".tsx") ? "" : ".ts"));
    const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    const exports = {};
    new Function("exports", "require", outputText)(exports, load);
    return mocks[name] = exports;
  }
  return load;
}

function elements(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => elements(node, type));
  if (!tree?.props) return [];
  return [...(tree.type === type ? [tree.props] : []), ...elements(tree.props.children, type)];
}

const metrics = fixture()("@/lib/dashboard-metrics");
test("courrier and fine show identical history, visibility and notification state", () => {
  const { deliveryStatus } = fixture()("@/lib/fine-delivery-status");
  for (const visibleClient of [true, false]) {
    for (const sent of [true, false]) {
      const transmissionClient = {
        historique: sent ? [
          { date: "2026-03-01", action: "Transmis à Demo" },
          { date: "2026-03-02", action: "Retiré du portail client" },
        ] : [],
        notifications: [{ status: "echec" }, { status: "envoye" }],
      };
      const fine = deliveryStatus({ visibleClient, transmissionClient });
      assert.deepEqual(fine, deliveryStatus({ visibleClient, data: { transmissionClient } }));
      assert.equal(fine.sent, sent);
      assert.equal(fine.visible, visibleClient);
      assert.equal(fine.sentAt, sent ? "2026-03-01" : null);
      assert.equal(fine.failed, 1);
      assert.equal(fine.notified, 1);
    }
  }
});

test("preparation alone is not delivery and legacy recipient lists are deduplicated", () => {
  const { deliveryStatus } = fixture()("@/lib/fine-delivery-status");
  const source = { data: { transmission: { clientDetecte: "Demo" }, transmissionClient: { transmisAt: "invalid", societes: [] } } };
  assert.equal(deliveryStatus(source).sent, false);
  const legacy = deliveryStatus({ ...source, societesDestinataires: ["Demo", " Demo ", " "] });
  assert.deepEqual(legacy.targets, ["Demo"]);
  assert.equal(legacy.sent, true);
  assert.equal(legacy.sentAt, null);
});

test("cross filters separate a hidden delivery from a visible document with no history", async () => {
  const list = fixture()("@/app/courriers/page.tsx").default;
  for (const [transmission, portail] of [["oui", "masque"], ["non", "visible"]]) {
    const page = await list({ searchParams: { categorie: "contravention", transmission, portail } });
    const rows = elements(page, "li");
    assert.equal(rows.length, 1);
    const { status } = elements(rows[0].children, "DeliveryBadges")[0];
    assert.equal(status.sent, transmission === "oui");
    assert.equal(status.visible, portail === "visible");
  }
});
test("Paris midnight, invalid dates and the day of payment", () => {
  const today = metrics.parisDay(new Date("2026-03-29T22:15:00Z"));
  assert.equal(today, Date.UTC(2026, 2, 30));
  assert.equal(metrics.parseFrDate("31/02/2026"), null);
  const fine = { statutPaiement: "En attente", dateLimitePaiement: "30/03/2026" };
  assert.equal(metrics.isFineOverdue(fine, today), false);
  assert.equal(metrics.isFineOverdue(fine, today + 86400000), true);
  assert.equal(metrics.isFineOverdue({ ...fine, statutPaiement: "Payé" }, today + 86400000), false);
});

test("the receipt period determines every series, including partial treatment", () => {
  const rows = ["traite", "non-traite", "partiel", "traite"].map((status, i) => ({
    status, visible: true, receivedAt: new Date(i === 3 ? "2025-01-01" : "2026-01-31T23:30:00Z"),
  }));
  for (const [period, length] of [["7", 7], ["30", 30], ["365", 12]]) {
    const data = metrics.documentMetrics(rows, period, Date.UTC(2026, 1, 1));
    assert.equal(data.thisMonth, 3);
    assert.equal(data.visible, 3);
    assert.equal(data.activity.length, length);
    assert.equal(data.activity.at(-1).recus, 3);
    assert.equal(data.activity.at(-1).traites, 1);
  }
});

test("balance and count exclude paid, refunded, zero and unknown amounts together", () => {
  assert.deepEqual(metrics.outstandingAmounts([
    { montantAmende: 15.25 }, { montantAmende: null }, { montantAmende: 23, statutPaiement: "Payé" },
  ], [{ cents: 100 }, { cents: 0 }, { cents: 500, status: "Remboursé" }]), { cents: 1625, count: 2 });
});

test("dashboard links match the scoped inbox, including older scans and every urgent item", async () => {
  const load = fixture();
  const dashboard = load("@/app/page.tsx").default;
  const list = load("@/app/courriers/page.tsx").default;
  const tree = await dashboard({});
  const stats = elements(tree, "OverviewBlock")[0].stats;
  assert.deepEqual(stats.map(stat => stat.value), [10, 0, 1, 2, 3]);
  assert.equal(stats[0].label, "Échéances dépassées");
  assert.equal(stats[1].label, "Désignations à surveiller");
  assert.equal(stats[2].href, "/admin/traitement/pret");
  assert.equal(stats[3].href, "/admin/scans?periode=jour");
  assert.equal(stats[4].href, "/admin/scans?periode=avant");
  const raw = await load("@/lib/document-inbox").scanReviewCounts({ societe: { in: ["Demo"] } });
  assert.equal(raw.count, 4);
  assert.equal(elements(tree, "CategoryDonut")[0].total, 6);
  const donut = elements(tree, "CategoryDonut")[0];
  assert.equal(donut.segments.reduce((sum, segment) => sum + segment.value, 0), 6);
  for (const { href, value } of donut.segments) {
    const params = new URL(href, "https://example.test").searchParams;
    const page = await list({ searchParams: Object.fromEntries(params) });
    assert.equal(elements(page, "li").length, value);
  }
  const filtered = await list({ searchParams: { categorie: "facture", traitement: "partiel", societe: "Demo" } });
  assert.equal(elements(filtered, "li").length, 1);
  const panel = elements(tree, "PriorityPanel")[0];
  assert.equal(panel.items.length, 3);
  assert.equal(panel.totalCount, 10);
  const expanded = await dashboard({ searchParams: Object.fromEntries(new URL(panel.toggle.href, "https://example.test").searchParams) });
  assert.equal(elements(expanded, "PriorityPanel")[0].items.length, 10);
});
