import { readFile, access } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = process.cwd();
const required = [
  "index.html",
  "studio.html",
  "assets/css/main.css",
  "assets/css/main-responsive.css",
  "assets/css/studio.css",
  "assets/css/studio-enhanced.css",
  "assets/js/main.bundle.js",
  "assets/js/studio-v2.js",
  "tests/codec-selftest.html"
];

for (const file of required) await access(resolve(root, file));

for (const file of ["assets/js/main.bundle.js", "assets/js/studio-v2.js"]) {
  const result = spawnSync(process.execPath, ["--check", resolve(root, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || `${file} sözdizimi denetimi başarısız.`);
}

const studio = await readFile(resolve(root, "studio.html"), "utf8");
const ids = [...studio.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) throw new Error(`Yinelenen HTML kimlikleri: ${[...new Set(duplicates)].join(", ")}`);

for (const reference of ["assets/css/studio-enhanced.css", "assets/js/studio-v2.js"]) {
  if (!studio.includes(reference)) throw new Error(`studio.html eksik kaynak: ${reference}`);
}

console.log(`PixelForge denetimi başarılı: ${required.length} kaynak, ${ids.length} benzersiz kimlik.`);
