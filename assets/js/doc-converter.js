/* PixelForge — Client-side Word (.docx) <-> PDF converter (no server, no CDN) */
(() => {
  "use strict";

  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const latin1Decoder = new TextDecoder("latin1");

  const sanitizeXmlText = (str) =>
    String(str ?? "")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFE\uFFFF]/g, "")
      .replace(/\uFFFD/g, "");

  const escapeXml = (str) =>
    sanitizeXmlText(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");

  async function inflateBytes(bytes, format) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Bu tarayıcı DecompressionStream özelliğini desteklemiyor.");
    }
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const response = new Response(ds.readable);
    return new Uint8Array(await response.arrayBuffer());
  }

  // Minimal ZIP reader for .docx (supports stored=0 and deflate=8)
  async function readZipEntries(arrayBuffer) {
    const data = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
    let eocd = -1;
    for (let i = data.length - 22; i >= Math.max(0, data.length - 65558); i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd === -1) throw new Error("Geçerli bir .docx (ZIP) arşivi bulunamadı.");
    const entryCount = view.getUint16(eocd + 10, true);
    let cdOffset = view.getUint32(eocd + 16, true);
    const entries = new Map();

    for (let i = 0; i < entryCount; i += 1) {
      if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
      const method = view.getUint16(cdOffset + 10, true);
      const compSize = view.getUint32(cdOffset + 20, true);
      const nameLen = view.getUint16(cdOffset + 28, true);
      const extraLen = view.getUint16(cdOffset + 30, true);
      const commentLen = view.getUint16(cdOffset + 32, true);
      const localOffset = view.getUint32(cdOffset + 42, true);
      const name = decoder.decode(data.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
      cdOffset += 46 + nameLen + extraLen + commentLen;

      if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + lNameLen + lExtraLen;
      const raw = data.subarray(start, start + compSize);
      entries.set(name, { method, raw });
    }
    return entries;
  }

  async function getZipText(entries, name) {
    const entry = entries.get(name);
    if (!entry) return "";
    if (entry.method === 0) return decoder.decode(entry.raw);
    if (entry.method === 8) {
      const inflated = await inflateBytes(entry.raw, "deflate-raw");
      return decoder.decode(inflated);
    }
    throw new Error(`Desteklenmeyen sıkıştırma yöntemi: ${entry.method}`);
  }

  function extractDocxBlocks(xmlText) {
    const doc = new DOMParser().parseFromString(xmlText, "application/xml");
    const blocks = [];
    const body = doc.getElementsByTagNameNS("*", "body")[0] || doc.documentElement;
    if (!body) return blocks;

    const getParagraphText = (pEl) => {
      const parts = [];
      const walk = (node) => {
        if (!node || node.nodeType !== 1) return;
        const ln = node.localName;
        if (ln === "t") parts.push(node.textContent || "");
        else if (ln === "tab") parts.push("    ");
        else if (ln === "br") parts.push("\n");
        else {
          for (const child of node.childNodes) walk(child);
        }
      };
      walk(pEl);
      return parts.join("").replace(/\u00a0/g, " ");
    };

    for (const child of body.childNodes) {
      if (child.nodeType !== 1) continue;
      if (child.localName === "p") {
        const text = getParagraphText(child).trim();
        if (!text) {
          blocks.push({ type: "spacer", text: "" });
          continue;
        }
        const styleEl = child.getElementsByTagNameNS("*", "pStyle")[0];
        const styleVal = (styleEl?.getAttribute("w:val") || styleEl?.getAttribute("val") || "").toLowerCase();
        const isNum = child.getElementsByTagNameNS("*", "numPr").length > 0;
        if (styleVal.includes("title") || styleVal.includes("heading1")) {
          blocks.push({ type: "h1", text });
        } else if (styleVal.includes("heading2") || styleVal.includes("heading3")) {
          blocks.push({ type: "h2", text });
        } else if (isNum) {
          blocks.push({ type: "bullet", text: "• " + text });
        } else {
          blocks.push({ type: "p", text });
        }
      } else if (child.localName === "tbl") {
        const rows = child.getElementsByTagNameNS("*", "tr");
        for (const row of rows) {
          const cells = [...row.getElementsByTagNameNS("*", "tc")].map((tc) =>
            [...tc.getElementsByTagNameNS("*", "p")]
              .map((p) => getParagraphText(p).trim())
              .filter(Boolean)
              .join(" ")
          );
          const line = cells.filter(Boolean).join("  |  ");
          if (line) blocks.push({ type: "table", text: line });
        }
        blocks.push({ type: "spacer", text: "" });
      }
    }
    return blocks;
  }

  function wrapText(ctx, text, maxWidth) {
    const paragraphs = String(text || "").split("\n");
    const lines = [];
    for (const para of paragraphs) {
      if (!para.trim()) {
        lines.push("");
        continue;
      }
      const words = para.split(/\s+/);
      let current = "";
      for (const word of words) {
        const candidate = current ? current + " " + word : word;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
        } else {
          if (current) lines.push(current);
          if (ctx.measureText(word).width > maxWidth) {
            let chunk = "";
            for (const ch of word) {
              if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
                lines.push(chunk);
                chunk = ch;
              } else chunk += ch;
            }
            current = chunk;
          } else {
            current = word;
          }
        }
      }
      if (current) lines.push(current);
    }
    return lines;
  }

  function renderBlocksToCanvases(blocks) {
    const W = 1240;
    const H = 1754;
    const marginX = 96;
    const marginTop = 96;
    const marginBottom = 104;
    const maxWidth = W - marginX * 2;
    const canvases = [];

    const newPage = () => {
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#181d27";
      ctx.textBaseline = "top";
      canvases.push(canvas);
      return { canvas, ctx, y: marginTop };
    };

    let page = newPage();
    const list = blocks.length ? blocks : [{ type: "p", text: "(Belgede okunabilir metin bulunamadı.)" }];

    for (const block of list) {
      if (block.type === "spacer") {
        page.y += 14;
        continue;
      }
      let font = '400 25px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
      let lineHeight = 38;
      let gapAfter = 12;
      let color = "#1f2430";
      if (block.type === "h1") {
        font = '700 42px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
        lineHeight = 56;
        gapAfter = 20;
        color = "#0e1320";
        if (page.y > marginTop) page.y += 12;
      } else if (block.type === "h2") {
        font = '700 31px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
        lineHeight = 44;
        gapAfter = 14;
        color = "#1b2436";
        if (page.y > marginTop) page.y += 8;
      } else if (block.type === "table") {
        font = '500 22px ui-monospace, "Cascadia Mono", Consolas, monospace';
        lineHeight = 34;
        gapAfter = 8;
        color = "#283145";
      }

      page.ctx.font = font;
      const lines = wrapText(page.ctx, block.text, maxWidth);
      for (const line of lines) {
        if (page.y + lineHeight > H - marginBottom) {
          page = newPage();
          page.ctx.font = font;
        }
        page.ctx.fillStyle = color;
        page.ctx.fillText(line, marginX, page.y);
        page.y += lineHeight;
      }
      page.y += gapAfter;
    }

    // Page numbers
    canvases.forEach((canvas, idx) => {
      const ctx = canvas.getContext("2d");
      ctx.font = "500 20px system-ui, -apple-system, Arial, sans-serif";
      ctx.fillStyle = "#6b7385";
      ctx.textAlign = "center";
      ctx.fillText(`${idx + 1} / ${canvases.length}`, W / 2, H - 56);
    });
    return canvases;
  }

  async function convertDocxToPdf(file) {
    const core = window.PixelForgeCore;
    if (!core?.buildPdfFromCanvases) throw new Error("PDF motoru henüz hazır değil.");
    const buffer = await file.arrayBuffer();
    const entries = await readZipEntries(buffer);
    const xml = await getZipText(entries, "word/document.xml");
    if (!xml) throw new Error("word/document.xml dosyası bulunamadı. Dosya geçerli bir .docx olmayabilir.");
    const blocks = extractDocxBlocks(xml);
    const canvases = renderBlocksToCanvases(blocks);
    const blob = await core.buildPdfFromCanvases(canvases);
    const textCount = blocks.filter((b) => b.text).length;
    return {
      blob,
      filename: file.name.replace(/\.docx$/i, "") + ".pdf",
      summary: `${canvases.length} sayfa · ${textCount} metin bloğu PDF'e dönüştürüldü.`
    };
  }

  // Decode PDF literal string escapes
  function decodePdfString(s) {
    return s
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\\(/g, "(")
      .replace(/\\\)/g, ")")
      .replace(/\\\\/g, "\\")
      .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
  }

  function extractTextFromPdfContent(contentStr) {
    const pieces = [];
    // Match (...) Tj
    for (const m of contentStr.matchAll(/\(((?:\\.|[^\\()])*)\)\s*Tj/g)) {
      pieces.push(decodePdfString(m[1]));
    }
    // Match [...] TJ
    for (const m of contentStr.matchAll(/\[((?:\\.|[^\]])*?)\]\s*TJ/g)) {
      const inner = m[1];
      const lineParts = [];
      for (const sm of inner.matchAll(/\(((?:\\.|[^\\()])*)\)/g)) {
        lineParts.push(decodePdfString(sm[1]));
      }
      if (lineParts.length) pieces.push(lineParts.join(""));
    }
    return pieces
      .join("\n")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, " ")
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean);
  }

  async function extractPdfParagraphs(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const raw = latin1Decoder.decode(bytes);
    const paragraphs = [];

    let idx = 0;
    while (idx < raw.length) {
      const sPos = raw.indexOf("stream", idx);
      if (sPos === -1) break;
      const ePos = raw.indexOf("endstream", sPos + 6);
      if (ePos === -1) break;
      const header = raw.slice(Math.max(0, sPos - 260), sPos);
      let start = sPos + 6;
      if (raw[start] === "\r" && raw[start + 1] === "\n") start += 2;
      else if (raw[start] === "\n" || raw[start] === "\r") start += 1;
      let end = ePos;
      while (end > start && (raw[end - 1] === "\n" || raw[end - 1] === "\r")) end -= 1;

      if (!/\/Subtype\s*\/Image/i.test(header)) {
        const chunk = bytes.subarray(start, end);
        let decoded = "";
        if (/\/FlateDecode/i.test(header)) {
          try {
            const inflated = await inflateBytes(chunk, "deflate");
            decoded = latin1Decoder.decode(inflated);
          } catch (_) {
            try {
              const inflated = await inflateBytes(chunk, "deflate-raw");
              decoded = latin1Decoder.decode(inflated);
            } catch (_) {
              decoded = "";
            }
          }
        } else {
          decoded = latin1Decoder.decode(chunk);
        }
        if (decoded && (decoded.includes("Tj") || decoded.includes("TJ"))) {
          paragraphs.push(...extractTextFromPdfContent(decoded));
        }
      }
      idx = ePos + 9;
    }
    return paragraphs;
  }

  function buildDocxXml(paragraphs) {
    const body = paragraphs
      .map((text) => {
        const clean = escapeXml(text);
        return `<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t xml:space="preserve">${clean}</w:t></w:r></w:p>`;
      })
      .join("");
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body>` +
      `</w:document>`
    );
  }

  async function convertPdfToDocx(file) {
    const core = window.PixelForgeCore;
    if (!core?.createZip) throw new Error("ZIP/DOCX motoru henüz hazır değil.");
    const buffer = await file.arrayBuffer();
    const paragraphs = (await extractPdfParagraphs(buffer))
      .map((p) => sanitizeXmlText(p).trim())
      .filter(Boolean);
    const list = paragraphs.length
      ? paragraphs
      : ["Bu PDF'de doğrudan çıkarılabilir metin akışı bulunamadı (taranmış/görsel tabanlı PDF olabilir)."];

    const contentTypes =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
      `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
      `</Types>`;

    const rels =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
      `</Relationships>`;

    const docRels =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`;

    const stylesXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
      `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>` +
      `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>` +
      `</w:styles>`;

    const zipFiles = [
      { name: "[Content_Types].xml", bytes: encoder.encode(contentTypes) },
      { name: "_rels/.rels", bytes: encoder.encode(rels) },
      { name: "word/_rels/document.xml.rels", bytes: encoder.encode(docRels) },
      { name: "word/styles.xml", bytes: encoder.encode(stylesXml) },
      { name: "word/document.xml", bytes: encoder.encode(buildDocxXml(list)) }
    ];
    const zipBlob = await core.createZip(zipFiles);
    const docxBlob = new Blob([zipBlob], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });
    return {
      blob: docxBlob,
      filename: file.name.replace(/\.pdf$/i, "") + ".docx",
      summary: paragraphs.length
        ? `${paragraphs.length} metin satırı Word (.docx) belgesine aktarıldı.`
        : "Taranmış/görsel tabanlı PDF tespit edildi; uyarı metniyle .docx oluşturuldu."
    };
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function bindDocConverter() {
    const openBtn = document.getElementById("openDocConverterBtn");
    const modal = document.getElementById("docModal");
    const closeBtn = document.getElementById("closeDocModal");
    const fileInput = document.getElementById("docFileInput");
    const dropArea = document.getElementById("docDropArea");
    const statusEl = document.getElementById("docStatus");
    const resultBtn = document.getElementById("docDownloadBtn");
    if (!modal || !fileInput) return;

    let lastResult = null;
    const setOpen = (open) => {
      modal.classList.toggle("hidden", !open);
      if (open) {
        statusEl.textContent = "Bir .docx veya .pdf dosyası seç ya da buraya sürükle.";
        statusEl.classList.remove("is-error");
        resultBtn.classList.add("hidden");
        lastResult = null;
      }
    };

    const handleFile = async (file) => {
      if (!file) return;
      const lower = file.name.toLowerCase();
      statusEl.classList.remove("is-error");
      resultBtn.classList.add("hidden");
      lastResult = null;
      try {
        if (lower.endsWith(".docx")) {
          statusEl.textContent = "Word (.docx) belgesi PDF'e dönüştürülüyor…";
          lastResult = await convertDocxToPdf(file);
        } else if (lower.endsWith(".pdf")) {
          statusEl.textContent = "PDF metni Word (.docx) belgesine çıkarılıyor…";
          lastResult = await convertPdfToDocx(file);
        } else {
          throw new Error("Lütfen .docx veya .pdf uzantılı bir dosya seç.");
        }
        statusEl.textContent = `Hazır: ${lastResult.summary}`;
        resultBtn.textContent = `${lastResult.filename} indir ↓`;
        resultBtn.classList.remove("hidden");
      } catch (err) {
        statusEl.textContent = `Hata: ${err.message}`;
        statusEl.classList.add("is-error");
      }
    };

    openBtn?.addEventListener("click", () => setOpen(true));
    window.openDocConverterModal = () => setOpen(true);
    closeBtn?.addEventListener("click", () => setOpen(false));
    modal.addEventListener("click", (e) => { if (e.target === modal) setOpen(false); });
    fileInput.addEventListener("change", () => {
      handleFile(fileInput.files?.[0]);
      fileInput.value = "";
    });
    if (dropArea) {
      dropArea.addEventListener("click", () => fileInput.click());
      dropArea.addEventListener("dragover", (e) => { e.preventDefault(); dropArea.classList.add("is-dragover"); });
      dropArea.addEventListener("dragleave", () => dropArea.classList.remove("is-dragover"));
      dropArea.addEventListener("drop", (e) => {
        e.preventDefault();
        dropArea.classList.remove("is-dragover");
        handleFile(e.dataTransfer?.files?.[0]);
      });
    }
    resultBtn?.addEventListener("click", () => {
      if (lastResult) downloadBlob(lastResult.blob, lastResult.filename);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !modal.classList.contains("hidden")) setOpen(false);
    });
  }

  window.PixelForgeDocConverter = { convertDocxToPdf, convertPdfToDocx };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindDocConverter, { once: true });
  else bindDocConverter();
})();
