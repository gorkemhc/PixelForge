import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const studioHtml = await readFile(new URL("../studio.html", import.meta.url), "utf8");
const studioJs = await readFile(new URL("../assets/js/studio-v2.js", import.meta.url), "utf8");
const studioCss = await readFile(new URL("../assets/css/studio-enhanced.css", import.meta.url), "utf8");

test("Studio çoklu dosya ve erişilebilir yakınlaştırma desteğini yükler", () => {
  assert.match(studioHtml, /id="fileInput"[^>]+multiple/);
  assert.doesNotMatch(studioHtml, /maximum-scale=1/);
  assert.match(studioHtml, /id="cropOverlay"/);
  assert.match(studioHtml, /id="selectionOverlay"/);
});

test("Gerçek çıktı kodlayıcıları ve toplu indirme yolları bulunur", () => {
  for (const feature of [
    "canvasToGif",
    "canvasToIco",
    "buildPdfFromCanvases",
    "createZip",
    "downloadAllZip",
    "mergeAllPdf"
  ]) assert.match(studioJs, new RegExp(`\\b${feature}\\b`));
});

test("Office ve PDF içe aktarma destekleniyormuş gibi gösterilmez", () => {
  assert.match(studioJs, /Office, TIFF ve PDF içe aktarma sunucu\/özel çözücü olmadan etkinleştirilmez/);
  assert.doesNotMatch(studioHtml, /accept="[^"]*application\/pdf/);
});

test("Mobil etkileşim ve azaltılmış hareket stilleri tanımlıdır", () => {
  assert.match(studioCss, /touch-action:none/);
  assert.match(studioCss, /prefers-reduced-motion:reduce/);
  assert.match(studioCss, /@media\(max-width:480px\)/);
});
