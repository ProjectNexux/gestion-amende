const test = require("node:test");
const assert = require("node:assert/strict");
require("tsx/cjs");
const { pageContext, browserFamily, sensitive, imageTypes, maxBytes } = require("./support/types.ts");

test("ticket context never forwards a private identifier, query, setup link or fragment", () => {
  for (const [url, safe] of [
    ["/admin/scans/lot?code=private#token", "/admin/scans/lot"],
    ["/client/contraventions/ABC-123?document=private", "/client/contraventions/fiche"],
    ["/client-setup/secret-value", "/fiche/fiche"],
    ["/admin/clients/user%40example.invalid", "/admin/clients/fiche"],
    ["/?access_token=test", "/"],
  ]) {
    assert.equal(pageContext(url), safe);
    assert.equal(pageContext(safe), safe);
  }
});

test("browser identification keeps only a known family", () => {
  assert.equal(browserFamily("Chrome/100 Safari/500 Edg/100 example"), "Edge");
  assert.equal(browserFamily("FxiOS/100 Safari/500 example"), "Firefox");
  assert.equal(browserFamily("private-device-name"), "Autre");
});

test("sensitive values are refused without preventing a bug report about login", () => {
  for (const text of [
    "Mot de passe : exemple", "Mot de passe est fictif", "authorization=demo",
    "Cookie: valeur", "code d’accès : test", "clé API = exemple", "Bearer exemple",
    "https://example.invalid/path?secret=ignored", "https://user:pass@example.invalid",
    "session=exemple", "sk-fictif-012345678910121314", "eyJdemo.example.test",
  ]) assert.equal(sensitive(text), true, text);
  for (const text of ["Je ne peux plus modifier mon mot de passe.", "Le statut est incorrect", "Le cookie a expiré."]) {
    assert.equal(sensitive(text), false);
  }
});

test("attachment limits are shared between the form and the server", () => {
  assert.deepEqual(imageTypes, ["image/png", "image/jpeg", "image/webp"]);
  assert.equal(maxBytes, 3 * 1024 * 1024);
});
