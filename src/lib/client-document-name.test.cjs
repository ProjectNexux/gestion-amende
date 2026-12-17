require("tsx/cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { clientDocumentName: label, clientDownloadName: download } = require("./client-document-name.ts");
const { fineFileDisposition } = require("./fine-file-name.ts");
const fileName = "Facture_Atlas-Démo_2026-12-16_1202_o4jy2fm8.pdf";
const doc = Object.freeze({ type: "facture", fileName, fileMime: "application/pdf", receivedAt: "2026-12-15T23:15:00Z",
  data: { reference: "AT-2601", montant: 125, transmissionClient: { titre: fileName } } });
test("client — numéro, zéros et montant français sans modifier le nom stocké", () => {
  assert.equal(label(doc), "Facture AT-2601 · 125,00\u00a0€");
  assert.equal(download(doc), label(doc) + ".pdf");
  assert.equal(doc.fileName, fileName);
  assert.equal(label({...doc, data: { reference: "0001/A", montant: 1234.5 }}), "Facture 0001/A · 1\u202f234,50\u00a0€");
});
test("client — titre personnalisé, justificatif du client et ancien fichier", () => {
  assert.equal(label({...doc, data: {...doc.data, transmissionClient:{titre:"Acompte façade"}}}), "Acompte façade");
  assert.equal(download({...doc, type:"client_envoi",fileName:"Ma pièce.png",fileMime:"image/png"}), "Ma pièce.png");
  assert.equal(label({...doc, fileName:"Bail.pdf",data:null}),"Bail.pdf");
});
test("client — données partielles, incohérentes et suggestions ignorées", () => {
  assert.equal(label({...doc, data:{reference:"T-1",montant:NaN}}), "Facture T-1");
  assert.equal(label({...doc, data:{montant:52.1}}), "Facture · 52,10\u00a0€");
  assert.equal(label({...doc, data:{reference:{},montant:"?",societeRecognition:{suggestion:{ref:"INVISIBLE", amount:50}}}}), "Facture du 16/12/2026");
  assert.equal(label({...doc, type:"mise_en_demeure",data:{reference:"A-4",montantDu:24}}), "Mise en demeure A-4 · 24,00\u00a0€");
});
test("client — extension réelle, en-tête de téléchargement UTF-8 et nom sûr", () => {
  const name=download({...doc,fileMime:"image/jpeg",data:{reference:'É/5"\r\nX: mauvais',montant:20}});
  assert.doesNotMatch(name, /[\r\n"\\/:]/);
  assert.match(name, /\.jpg$/);
  const disposition=fineFileDisposition(name,true);
  assert.match(disposition,/^attachment; filename="/);
  assert.equal(decodeURIComponent(disposition.split("UTF-8''")[1]),name);
  assert.match(fineFileDisposition(name,false),/^inline;/);
});
