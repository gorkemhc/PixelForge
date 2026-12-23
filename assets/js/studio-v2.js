(() => {
  "use strict";

  const MAX_FILE_SIZE = 40 * 1024 * 1024;
  const MAX_FILES = 20;
  const MAX_PIXELS = 32_000_000;
  const MASK_MAX_EDGE = 1024;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const clone = value => JSON.parse(JSON.stringify(value));
  const debounce = (fn, wait = 180) => {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  };
  const getPath = (object, path) => path.split(".").reduce((value, key) => value?.[key], object);
  const setPath = (object, path, value) => {
    const keys = path.split(".");
    const last = keys.pop();
    const target = keys.reduce((value, key) => value[key], object);
    target[last] = value;
  };
  const escapeHtml = value => String(value ?? "").replace(/[&<>'"]/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
  const formatBytes = (bytes, digits = 1) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "—";
    const units = ["B", "KB", "MB", "GB"];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : digits)} ${units[index]}`;
  };
  const safeName = value => String(value || "pixelforge-output")
    .trim()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9ğüşöçıİĞÜŞÖÇ_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "pixelforge-output";
  const extForMime = mime => ({
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/gif": "gif",
    "image/x-icon": "ico",
    "application/pdf": "pdf"
  })[mime] || "png";
  const labelForMime = mime => ({
    "image/png": "PNG",
    "image/jpeg": "JPG",
    "image/webp": "WEBP",
    "image/avif": "AVIF",
    "image/gif": "GIF",
    "image/x-icon": "ICO",
    "application/pdf": "PDF"
  })[mime] || "PNG";
  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const canvasToBlob = (canvas, mime, quality) => new Promise(resolve => canvas.toBlob(resolve, mime, quality));
  const blobToBytes = async blob => new Uint8Array(await blob.arrayBuffer());
  const concatBytes = (...chunks) => {
    const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
    const result = new Uint8Array(length);
    let offset = 0;
    chunks.forEach(chunk => {
      result.set(chunk, offset);
      offset += chunk.length;
    });
    return result;
  };
  const textBytes = value => new TextEncoder().encode(value);
  const little16 = value => new Uint8Array([value & 255, (value >>> 8) & 255]);
  const little32 = value => new Uint8Array([
    value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255
  ]);

  const FORMAT_OPTIONS = [
    { mime: "image/png", label: "PNG", icon: "PNG", detail: "Kayıpsız · şeffaflık", category: "Görsel" },
    { mime: "image/jpeg", label: "JPG / JPEG", icon: "JPG", detail: "Fotoğraf · küçük boyut", category: "Görsel" },
    { mime: "image/webp", label: "WebP", icon: "WEB", detail: "Modern web görseli", category: "Görsel", feature: "webp" },
    { mime: "image/avif", label: "AVIF", icon: "AVF", detail: "Yüksek sıkıştırma", category: "Görsel", feature: "avif" },
    { mime: "image/gif", label: "GIF", icon: "GIF", detail: "Gerçek tek kare çıktı", category: "Görsel" },
    { mime: "image/x-icon", label: "ICO", icon: "ICO", detail: "Favicon · en çok 256 px", category: "Görsel" },
    { mime: "application/pdf", label: "PDF", icon: "PDF", detail: "Tek veya çok sayfalı", category: "PDF" }
  ];

  const supportsCanvasMime = mime => {
    if (["image/png", "image/jpeg"].includes(mime)) return true;
    if (["image/gif", "image/x-icon", "application/pdf"].includes(mime)) return true;
    try {
      return document.createElement("canvas").toDataURL(mime).startsWith(`data:${mime}`);
    } catch {
      return false;
    }
  };

  const validateAndNormalizeFile = async file => {
    if (!(file instanceof File)) throw new Error("Dosya okunamadı.");
    if (file.size <= 0) throw new Error(`${file.name}: dosya boş.`);
    if (file.size > MAX_FILE_SIZE) {
      throw new Error(`${file.name}: dosya ${formatBytes(MAX_FILE_SIZE)} sınırını aşıyor.`);
    }
    const bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    const name = file.name.toLowerCase();
    let detected = "";
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) detected = "image/png";
    else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) detected = "image/jpeg";
    else if (String.fromCharCode(...bytes.slice(0, 6)).startsWith("GIF8")) detected = "image/gif";
    else if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") detected = "image/webp";
    else if (bytes[0] === 0x42 && bytes[1] === 0x4d) detected = "image/bmp";
    else if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) detected = "image/x-icon";
    else if (String.fromCharCode(...bytes.slice(4, 12)).includes("ftyp") && name.endsWith(".avif")) detected = "image/avif";

    const looksSvg = file.type === "image/svg+xml" || name.endsWith(".svg");
    if (looksSvg) {
      const raw = await file.text();
      const parser = new DOMParser();
      const documentSvg = parser.parseFromString(raw, "image/svg+xml");
      if (documentSvg.querySelector("parsererror") || documentSvg.documentElement.nodeName.toLowerCase() !== "svg") {
        throw new Error(`${file.name}: SVG yapısı bozuk.`);
      }
      documentSvg.querySelectorAll("script,foreignObject,iframe,object,embed").forEach(node => node.remove());
      documentSvg.querySelectorAll("*").forEach(node => {
        [...node.attributes].forEach(attribute => {
          const value = attribute.value.trim().toLowerCase();
          if (attribute.name.toLowerCase().startsWith("on") || value.startsWith("javascript:")) {
            node.removeAttribute(attribute.name);
          }
          if ((attribute.name === "href" || attribute.name.endsWith(":href")) && /^(https?:|data:text\/html)/i.test(value)) {
            node.removeAttribute(attribute.name);
          }
        });
      });
      const clean = new XMLSerializer().serializeToString(documentSvg);
      return new File([clean], file.name, { type: "image/svg+xml", lastModified: file.lastModified });
    }

    const allowed = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp", "image/avif", "image/x-icon"];
    if (!allowed.includes(detected)) {
      throw new Error(`${file.name}: desteklenen bir görsel imzası bulunamadı.`);
    }
    const declared = file.type?.toLowerCase();
    if (declared?.startsWith("image/") && declared !== detected && !(declared === "image/vnd.microsoft.icon" && detected === "image/x-icon")) {
      throw new Error(`${file.name}: dosya içeriği ile MIME türü eşleşmiyor.`);
    }
    return new File([file], file.name, { type: detected, lastModified: file.lastModified });
  };

  let crcTable;
  const crc32 = bytes => {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n += 1) {
        let value = n;
        for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
        crcTable[n] = value >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };

  const createZip = async files => {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const file of files) {
      const name = textBytes(file.name);
      const data = file.bytes || await blobToBytes(file.blob);
      const crc = crc32(data);
      const local = concatBytes(
        little32(0x04034b50), little16(20), little16(0x0800), little16(0),
        little16(dosTime), little16(dosDate), little32(crc), little32(data.length),
        little32(data.length), little16(name.length), little16(0), name, data
      );
      localParts.push(local);
      const central = concatBytes(
        little32(0x02014b50), little16(20), little16(20), little16(0x0800), little16(0),
        little16(dosTime), little16(dosDate), little32(crc), little32(data.length),
        little32(data.length), little16(name.length), little16(0), little16(0),
        little16(0), little16(0), little32(0), little32(offset), name
      );
      centralParts.push(central);
      offset += local.length;
    }
    const central = concatBytes(...centralParts);
    const end = concatBytes(
      little32(0x06054b50), little16(0), little16(0), little16(files.length),
      little16(files.length), little32(central.length), little32(offset), little16(0)
    );
    return new Blob([...localParts, central, end], { type: "application/zip" });
  };

  const canvasToGif = canvas => {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const indices = new Uint8Array(canvas.width * canvas.height);
    for (let source = 0, target = 0; source < pixels.length; source += 4, target += 1) {
      indices[target] = ((pixels[source] >> 5) << 5) | ((pixels[source + 1] >> 5) << 2) | (pixels[source + 2] >> 6);
    }
    const palette = new Uint8Array(256 * 3);
    let paletteOffset = 0;
    for (let red = 0; red < 8; red += 1) {
      for (let green = 0; green < 8; green += 1) {
        for (let blue = 0; blue < 4; blue += 1) {
          palette[paletteOffset++] = Math.round(red * 255 / 7);
          palette[paletteOffset++] = Math.round(green * 255 / 7);
          palette[paletteOffset++] = Math.round(blue * 255 / 3);
        }
      }
    }
    const codes = [];
    const clearCode = 256;
    const endCode = 257;
    for (let offset = 0; offset < indices.length; offset += 240) {
      codes.push(clearCode);
      const end = Math.min(indices.length, offset + 240);
      for (let index = offset; index < end; index += 1) codes.push(indices[index]);
    }
    codes.push(endCode);
    const packed = [];
    let current = 0;
    let bitCount = 0;
    for (const code of codes) {
      current |= code << bitCount;
      bitCount += 9;
      while (bitCount >= 8) {
        packed.push(current & 255);
        current >>>= 8;
        bitCount -= 8;
      }
    }
    if (bitCount) packed.push(current & 255);
    const blocks = [];
    for (let offset = 0; offset < packed.length; offset += 255) {
      const block = packed.slice(offset, offset + 255);
      blocks.push(new Uint8Array([block.length, ...block]));
    }
    return new Blob([
      textBytes("GIF89a"),
      little16(canvas.width), little16(canvas.height),
      new Uint8Array([0xf7, 0, 0]),
      palette,
      new Uint8Array([0x2c, 0, 0, 0, 0]),
      little16(canvas.width), little16(canvas.height),
      new Uint8Array([0, 8]),
      ...blocks,
      new Uint8Array([0, 0x3b])
    ], { type: "image/gif" });
  };

  const canvasToIco = async canvas => {
    const png = await canvasToBlob(canvas, "image/png");
    if (!png) throw new Error("ICO için PNG verisi oluşturulamadı.");
    const data = await blobToBytes(png);
    const header = new Uint8Array(22);
    const view = new DataView(header.buffer);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, 1, true);
    view.setUint8(6, canvas.width >= 256 ? 0 : canvas.width);
    view.setUint8(7, canvas.height >= 256 ? 0 : canvas.height);
    view.setUint8(8, 0);
    view.setUint8(9, 0);
    view.setUint16(10, 1, true);
    view.setUint16(12, 32, true);
    view.setUint32(14, data.length, true);
    view.setUint32(18, 22, true);
    return new Blob([header, data], { type: "image/x-icon" });
  };

  const buildPdfFromCanvases = async canvases => {
    if (!canvases.length) throw new Error("PDF için sayfa bulunamadı.");
    const images = [];
    for (const canvas of canvases) {
      const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.92);
      if (!jpeg) throw new Error("PDF sayfası için JPEG üretilemedi.");
      images.push({ width: canvas.width, height: canvas.height, bytes: await blobToBytes(jpeg) });
    }
    const objectCount = 2 + images.length * 3;
    const objects = new Array(objectCount + 1);
    objects[1] = textBytes("<< /Type /Catalog /Pages 2 0 R >>");
    const pageRefs = images.map((_, index) => `${5 + index * 3} 0 R`).join(" ");
    objects[2] = textBytes(`<< /Type /Pages /Kids [${pageRefs}] /Count ${images.length} >>`);
    images.forEach((image, index) => {
      const imageId = 3 + index * 3;
      const contentId = imageId + 1;
      const pageId = imageId + 2;
      const imageHead = textBytes(`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`);
      objects[imageId] = concatBytes(imageHead, image.bytes, textBytes("\nendstream"));
      const commands = textBytes(`q\n${image.width} 0 0 ${image.height} 0 0 cm\n/Im0 Do\nQ`);
      objects[contentId] = concatBytes(textBytes(`<< /Length ${commands.length} >>\nstream\n`), commands, textBytes("\nendstream"));
      objects[pageId] = textBytes(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${image.width} ${image.height}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    });
    const header = textBytes("%PDF-1.4\n%âãÏÓ\n");
    const bodyParts = [header];
    const offsets = new Array(objectCount + 1).fill(0);
    let offset = header.length;
    for (let id = 1; id <= objectCount; id += 1) {
      const part = concatBytes(textBytes(`${id} 0 obj\n`), objects[id], textBytes("\nendobj\n"));
      offsets[id] = offset;
      offset += part.length;
      bodyParts.push(part);
    }
    const xrefOffset = offset;
    let xref = `xref\n0 ${objectCount + 1}\n0000000000 65535 f \n`;
    for (let id = 1; id <= objectCount; id += 1) xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    xref += `trailer\n<< /Size ${objectCount + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    return new Blob([...bodyParts, textBytes(xref)], { type: "application/pdf" });
  };

  class History {
    constructor(limit = 45) {
      this.limit = limit;
      this.items = [];
      this.index = -1;
    }
    clear(state) {
      this.items = [];
      this.index = -1;
      if (state) this.push(state);
    }
    push(state) {
      const snapshot = clone(state);
      const current = this.items[this.index];
      if (current && JSON.stringify(current) === JSON.stringify(snapshot)) return;
      this.items = this.items.slice(0, this.index + 1);
      this.items.push(snapshot);
      if (this.items.length > this.limit) this.items.shift();
      this.index = this.items.length - 1;
    }
    undo() {
      if (this.index <= 0) return null;
      this.index -= 1;
      return clone(this.items[this.index]);
    }
    redo() {
      if (this.index < 0 || this.index >= this.items.length - 1) return null;
      this.index += 1;
      return clone(this.items[this.index]);
    }
    canUndo() { return this.index > 0; }
    canRedo() { return this.index >= 0 && this.index < this.items.length - 1; }
  }

  const DEFAULT_EFFECTS = Object.freeze({
    brightness: 100,
    contrast: 100,
    saturation: 100,
    exposure: 0,
    hue: 0,
    grayscale: 0,
    sepia: 0,
    invert: 0,
    blur: 0,
    temperature: 0,
    gamma: 1,
    vignette: 0,
    grain: 0,
    pixelate: 0,
    posterize: 0,
    shadows: 0,
    highlights: 0
  });

  class ImageEngine {
    constructor() {
      this.image = null;
      this.file = null;
      this.objectUrl = null;
      this.originalWidth = 0;
      this.originalHeight = 0;
      this.state = this.defaultState();
      this.maskCanvas = document.createElement("canvas");
      this.maskContext = this.maskCanvas.getContext("2d", { willReadFrequently: true });
      this.maskHasPixels = false;
      this.maskHistory = [];
      this.watermarkImage = null;
      this.watermarkUrl = null;
    }

    defaultState(width = 0, height = 0) {
      return {
        output: { width, height, mime: "image/png", quality: 0.9, background: "#ffffff" },
        crop: {
          ratio: "free", lock: false, x: 0, y: 0, width: 1, height: 1,
          unit: "px", dpi: 96
        },
        transform: { rotation: 0, flipX: false, flipY: false },
        effects: { ...DEFAULT_EFFECTS },
        selection: { enabled: false, tool: "brush", brushSize: 8, hardness: 70, visible: true },
        watermark: {
          enabled: false, mode: "text", text: "PixelForge", font: "Inter, Arial, sans-serif",
          size: 7, opacity: 55, color: "#ffffff", x: 82, y: 88, rotation: 0,
          shadow: true, stroke: false, repeat: false, spacingX: 28, spacingY: 22, stagger: true
        }
      };
    }

    async loadFile(file) {
      this.disposeImage();
      this.file = file;
      this.objectUrl = URL.createObjectURL(file);
      this.image = await new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = "async";
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`${file.name}: tarayıcı bu görseli çözemedi.`));
        image.src = this.objectUrl;
      });
      this.originalWidth = this.image.naturalWidth || this.image.width;
      this.originalHeight = this.image.naturalHeight || this.image.height;
      if (!this.originalWidth || !this.originalHeight) throw new Error(`${file.name}: görsel boyutları okunamadı.`);
      if (this.originalWidth * this.originalHeight > MAX_PIXELS) {
        throw new Error(`${file.name}: ${this.originalWidth} × ${this.originalHeight} piksel, ${Math.round(MAX_PIXELS / 1_000_000)} MP işleme sınırını aşıyor.`);
      }
      this.state = this.defaultState(this.originalWidth, this.originalHeight);
      this.resetMask();
      return {
        name: file.name,
        type: file.type,
        size: file.size,
        width: this.originalWidth,
        height: this.originalHeight
      };
    }

    disposeImage() {
      if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
      this.image = null;
    }

    dispose() {
      this.disposeImage();
      if (this.watermarkUrl) URL.revokeObjectURL(this.watermarkUrl);
      this.watermarkUrl = null;
      this.watermarkImage = null;
    }

    reset() {
      const mime = this.state.output.mime;
      this.state = this.defaultState(this.originalWidth, this.originalHeight);
      this.state.output.mime = mime;
      this.resetMask();
    }

    resetMask() {
      const scale = Math.min(1, MASK_MAX_EDGE / Math.max(this.originalWidth || 1, this.originalHeight || 1));
      this.maskCanvas.width = Math.max(1, Math.round((this.originalWidth || 1) * scale));
      this.maskCanvas.height = Math.max(1, Math.round((this.originalHeight || 1) * scale));
      this.maskContext = this.maskCanvas.getContext("2d", { willReadFrequently: true });
      this.maskContext.clearRect(0, 0, this.maskCanvas.width, this.maskCanvas.height);
      this.maskHasPixels = false;
      this.maskHistory = [];
    }

    saveMaskSnapshot() {
      if (!this.maskCanvas.width) return;
      this.maskHistory.push(this.maskCanvas.toDataURL("image/png"));
      if (this.maskHistory.length > 10) this.maskHistory.shift();
    }

    async undoMask() {
      const snapshot = this.maskHistory.pop();
      if (!snapshot) return false;
      await new Promise(resolve => {
        const image = new Image();
        image.onload = () => {
          this.maskContext.clearRect(0, 0, this.maskCanvas.width, this.maskCanvas.height);
          this.maskContext.drawImage(image, 0, 0);
          this.maskHasPixels = true;
          resolve();
        };
        image.src = snapshot;
      });
      return true;
    }

    clearMask() {
      this.saveMaskSnapshot();
      this.maskContext.clearRect(0, 0, this.maskCanvas.width, this.maskCanvas.height);
      this.maskHasPixels = false;
    }

    invertMask() {
      this.saveMaskSnapshot();
      const temporary = document.createElement("canvas");
      temporary.width = this.maskCanvas.width;
      temporary.height = this.maskCanvas.height;
      temporary.getContext("2d").drawImage(this.maskCanvas, 0, 0);
      this.maskContext.save();
      this.maskContext.globalCompositeOperation = "source-over";
      this.maskContext.fillStyle = "#fff";
      this.maskContext.fillRect(0, 0, this.maskCanvas.width, this.maskCanvas.height);
      this.maskContext.globalCompositeOperation = "destination-out";
      this.maskContext.drawImage(temporary, 0, 0);
      this.maskContext.restore();
      this.maskHasPixels = true;
    }

    paintMask(normalX, normalY, erase = false) {
      const size = Math.max(2, Math.min(this.maskCanvas.width, this.maskCanvas.height) * this.state.selection.brushSize / 100);
      const x = normalX * this.maskCanvas.width;
      const y = normalY * this.maskCanvas.height;
      const hardness = clamp(this.state.selection.hardness / 100, 0.05, 1);
      const gradient = this.maskContext.createRadialGradient(x, y, size * hardness * 0.5, x, y, size * 0.5);
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      this.maskContext.save();
      this.maskContext.globalCompositeOperation = erase ? "destination-out" : "source-over";
      this.maskContext.fillStyle = gradient;
      this.maskContext.beginPath();
      this.maskContext.arc(x, y, size * 0.5, 0, Math.PI * 2);
      this.maskContext.fill();
      this.maskContext.restore();
      this.maskHasPixels = true;
    }

    drawMaskShape(tool, startX, startY, endX, endY) {
      this.saveMaskSnapshot();
      const x = Math.min(startX, endX) * this.maskCanvas.width;
      const y = Math.min(startY, endY) * this.maskCanvas.height;
      const width = Math.abs(endX - startX) * this.maskCanvas.width;
      const height = Math.abs(endY - startY) * this.maskCanvas.height;
      this.maskContext.save();
      this.maskContext.fillStyle = "#fff";
      if (tool === "circle") {
        this.maskContext.beginPath();
        this.maskContext.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
        this.maskContext.fill();
      } else {
        this.maskContext.fillRect(x, y, width, height);
      }
      this.maskContext.restore();
      this.maskHasPixels = true;
    }

    async loadWatermark(file) {
      if (this.watermarkUrl) URL.revokeObjectURL(this.watermarkUrl);
      this.watermarkUrl = URL.createObjectURL(file);
      this.watermarkImage = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Filigran görseli açılamadı."));
        image.src = this.watermarkUrl;
      });
      this.state.watermark.mode = "image";
      this.state.watermark.enabled = true;
    }

    ratioValue(ratio = this.state.crop.ratio) {
      if (!ratio || ratio === "free") return null;
      const [width, height] = ratio.split(":").map(Number);
      return width > 0 && height > 0 ? width / height : null;
    }

    getSourceRect(cropPreview = false) {
      if (cropPreview) return { x: 0, y: 0, width: this.originalWidth, height: this.originalHeight };
      const crop = this.state.crop;
      return {
        x: clamp(crop.x, 0, 1) * this.originalWidth,
        y: clamp(crop.y, 0, 1) * this.originalHeight,
        width: clamp(crop.width, 0.01, 1) * this.originalWidth,
        height: clamp(crop.height, 0.01, 1) * this.originalHeight
      };
    }

    getBaseDimensions(cropPreview = false) {
      if (cropPreview) return { width: this.originalWidth, height: this.originalHeight };
      const width = clamp(Math.round(Number(this.state.output.width) || this.getSourceRect().width), 1, 16000);
      const height = clamp(Math.round(Number(this.state.output.height) || this.getSourceRect().height), 1, 16000);
      if (width * height > MAX_PIXELS) throw new Error(`Çıktı ${Math.round(MAX_PIXELS / 1_000_000)} MP sınırını aşıyor.`);
      return { width, height };
    }

    getFinalDimensions(scale = 1, cropPreview = false) {
      const base = this.getBaseDimensions(cropPreview);
      if (cropPreview) return { width: Math.round(base.width * scale), height: Math.round(base.height * scale) };
      const rotation = ((this.state.transform.rotation % 360) + 360) % 360;
      const swaps = rotation === 90 || rotation === 270;
      return {
        width: Math.max(1, Math.round((swaps ? base.height : base.width) * scale)),
        height: Math.max(1, Math.round((swaps ? base.width : base.height) * scale))
      };
    }

    filterString() {
      const effect = this.state.effects;
      const exposureBrightness = effect.brightness * 2 ** (effect.exposure / 100);
      return [
        `brightness(${exposureBrightness}%)`,
        `contrast(${effect.contrast}%)`,
        `saturate(${effect.saturation}%)`,
        `hue-rotate(${effect.hue}deg)`,
        `grayscale(${effect.grayscale}%)`,
        `sepia(${effect.sepia}%)`,
        `invert(${effect.invert}%)`,
        `blur(${effect.blur}px)`
      ].join(" ");
    }

    applyPixelEffects(canvas) {
      const effect = this.state.effects;
      if (effect.pixelate > 0) {
        const temporary = document.createElement("canvas");
        const factor = Math.max(1, Math.round(effect.pixelate));
        temporary.width = Math.max(1, Math.round(canvas.width / factor));
        temporary.height = Math.max(1, Math.round(canvas.height / factor));
        const small = temporary.getContext("2d");
        small.imageSmoothingEnabled = false;
        small.drawImage(canvas, 0, 0, temporary.width, temporary.height);
        const context = canvas.getContext("2d");
        context.imageSmoothingEnabled = false;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(temporary, 0, 0, canvas.width, canvas.height);
        context.imageSmoothingEnabled = true;
      }
      const manual = effect.temperature || effect.gamma !== 1 || effect.vignette || effect.grain ||
        effect.posterize || effect.shadows || effect.highlights;
      if (!manual) return;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const data = image.data;
      const gamma = Math.max(0.1, Number(effect.gamma) || 1);
      const levels = effect.posterize ? Math.max(2, Math.round(effect.posterize)) : 256;
      const centerX = canvas.width / 2;
      const centerY = canvas.height / 2;
      const maxDistance = Math.hypot(centerX, centerY);
      for (let offset = 0; offset < data.length; offset += 4) {
        let red = data[offset];
        let green = data[offset + 1];
        let blue = data[offset + 2];
        if (effect.temperature) {
          red += effect.temperature * 0.55;
          blue -= effect.temperature * 0.55;
        }
        if (gamma !== 1) {
          red = 255 * (red / 255) ** (1 / gamma);
          green = 255 * (green / 255) ** (1 / gamma);
          blue = 255 * (blue / 255) ** (1 / gamma);
        }
        const luminance = (red + green + blue) / 3;
        if (effect.shadows && luminance < 128) {
          const shift = effect.shadows * (1 - luminance / 128) * 0.7;
          red += shift; green += shift; blue += shift;
        }
        if (effect.highlights && luminance > 128) {
          const shift = effect.highlights * ((luminance - 128) / 127) * 0.7;
          red += shift; green += shift; blue += shift;
        }
        if (levels < 256) {
          const step = 255 / (levels - 1);
          red = Math.round(red / step) * step;
          green = Math.round(green / step) * step;
          blue = Math.round(blue / step) * step;
        }
        if (effect.vignette) {
          const pixel = offset / 4;
          const x = pixel % canvas.width;
          const y = Math.floor(pixel / canvas.width);
          const distance = Math.hypot(x - centerX, y - centerY) / maxDistance;
          const shade = 1 - clamp((distance - 0.25) * effect.vignette / 100, 0, 0.82);
          red *= shade; green *= shade; blue *= shade;
        }
        if (effect.grain) {
          const noise = (((offset * 9301 + 49297) % 233280) / 233280 - 0.5) * effect.grain * 1.7;
          red += noise; green += noise; blue += noise;
        }
        data[offset] = clamp(Math.round(red), 0, 255);
        data[offset + 1] = clamp(Math.round(green), 0, 255);
        data[offset + 2] = clamp(Math.round(blue), 0, 255);
      }
      context.putImageData(image, 0, 0);
    }

    render(canvas, { maxDimension = null, original = false, cropPreview = false } = {}) {
      if (!this.image) return null;
      if (original) return this.renderOriginal(canvas, maxDimension);
      const source = this.getSourceRect(cropPreview);
      const base = this.getBaseDimensions(cropPreview);
      const finalFull = this.getFinalDimensions(1, cropPreview);
      const scale = maxDimension ? Math.min(1, maxDimension / Math.max(finalFull.width, finalFull.height)) : 1;
      const width = Math.max(1, Math.round(base.width * scale));
      const height = Math.max(1, Math.round(base.height * scale));
      const filtered = document.createElement("canvas");
      filtered.width = width;
      filtered.height = height;
      const filteredContext = filtered.getContext("2d", { alpha: true });
      filteredContext.imageSmoothingEnabled = true;
      filteredContext.imageSmoothingQuality = "high";
      filteredContext.filter = this.filterString();
      filteredContext.drawImage(this.image, source.x, source.y, source.width, source.height, 0, 0, width, height);
      filteredContext.filter = "none";
      this.applyPixelEffects(filtered);

      const baseCanvas = document.createElement("canvas");
      baseCanvas.width = width;
      baseCanvas.height = height;
      const baseContext = baseCanvas.getContext("2d", { alpha: true });
      if (this.state.selection.enabled && this.maskHasPixels) {
        baseContext.drawImage(this.image, source.x, source.y, source.width, source.height, 0, 0, width, height);
        const mask = document.createElement("canvas");
        mask.width = width;
        mask.height = height;
        const maskContext = mask.getContext("2d");
        const sx = source.x / this.originalWidth * this.maskCanvas.width;
        const sy = source.y / this.originalHeight * this.maskCanvas.height;
        const sw = source.width / this.originalWidth * this.maskCanvas.width;
        const sh = source.height / this.originalHeight * this.maskCanvas.height;
        maskContext.drawImage(this.maskCanvas, sx, sy, sw, sh, 0, 0, width, height);
        filteredContext.globalCompositeOperation = "destination-in";
        filteredContext.drawImage(mask, 0, 0);
        filteredContext.globalCompositeOperation = "source-over";
        baseContext.drawImage(filtered, 0, 0);
      } else {
        baseContext.drawImage(filtered, 0, 0);
      }

      if (cropPreview) {
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { alpha: true });
        context.clearRect(0, 0, width, height);
        context.drawImage(baseCanvas, 0, 0);
        return { width, height, scale, unscaled: finalFull, cropPreview: true };
      }

      const rotation = ((this.state.transform.rotation % 360) + 360) % 360;
      const swaps = rotation === 90 || rotation === 270;
      const outputWidth = swaps ? height : width;
      const outputHeight = swaps ? width : height;
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      const context = canvas.getContext("2d", { alpha: true });
      const flattened = ["image/jpeg", "image/gif", "application/pdf"].includes(this.state.output.mime);
      if (flattened) {
        context.fillStyle = this.state.output.background || "#ffffff";
        context.fillRect(0, 0, outputWidth, outputHeight);
      } else {
        context.clearRect(0, 0, outputWidth, outputHeight);
      }
      context.save();
      context.translate(outputWidth / 2, outputHeight / 2);
      context.rotate(rotation * Math.PI / 180);
      context.scale(this.state.transform.flipX ? -1 : 1, this.state.transform.flipY ? -1 : 1);
      context.drawImage(baseCanvas, -width / 2, -height / 2);
      context.restore();
      if (this.state.watermark.enabled) this.drawWatermark(context, outputWidth, outputHeight);
      return { width: outputWidth, height: outputHeight, scale, unscaled: finalFull, cropPreview: false };
    }

    renderOriginal(canvas, maxDimension = null) {
      const scale = maxDimension ? Math.min(1, maxDimension / Math.max(this.originalWidth, this.originalHeight)) : 1;
      canvas.width = Math.max(1, Math.round(this.originalWidth * scale));
      canvas.height = Math.max(1, Math.round(this.originalHeight * scale));
      const context = canvas.getContext("2d");
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(this.image, 0, 0, canvas.width, canvas.height);
      return {
        width: canvas.width, height: canvas.height, scale,
        unscaled: { width: this.originalWidth, height: this.originalHeight }
      };
    }

    renderMaskOverlay(canvas, cropPreview = false) {
      canvas.width = Math.max(1, canvas.width);
      canvas.height = Math.max(1, canvas.height);
      const context = canvas.getContext("2d");
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (!this.maskHasPixels || !this.state.selection.enabled || !this.state.selection.visible) return;
      const source = this.getSourceRect(cropPreview);
      const sx = source.x / this.originalWidth * this.maskCanvas.width;
      const sy = source.y / this.originalHeight * this.maskCanvas.height;
      const sw = source.width / this.originalWidth * this.maskCanvas.width;
      const sh = source.height / this.originalHeight * this.maskCanvas.height;
      const temporary = document.createElement("canvas");
      temporary.width = canvas.width;
      temporary.height = canvas.height;
      temporary.getContext("2d").drawImage(this.maskCanvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      context.fillStyle = "#8b6cff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = "destination-in";
      context.drawImage(temporary, 0, 0);
      context.globalCompositeOperation = "source-over";
    }

    drawWatermark(context, width, height) {
      const watermark = this.state.watermark;
      const alpha = clamp(watermark.opacity / 100, 0.03, 1);
      const fontSize = Math.max(10, Math.round(Math.min(width, height) * watermark.size / 100));
      context.save();
      context.globalAlpha = alpha;
      context.fillStyle = watermark.color;
      context.strokeStyle = watermark.color;
      context.lineWidth = Math.max(1, fontSize * 0.045);
      context.font = `700 ${fontSize}px ${watermark.font}`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      if (watermark.shadow) {
        context.shadowColor = "rgba(0,0,0,.42)";
        context.shadowBlur = Math.max(2, fontSize * 0.14);
        context.shadowOffsetY = Math.max(1, fontSize * 0.07);
      }
      const drawItem = (x, y) => {
        if (watermark.mode === "image" && this.watermarkImage) {
          const itemWidth = Math.max(12, Math.min(width, height) * watermark.size / 100 * 3.2);
          const ratio = this.watermarkImage.naturalWidth / this.watermarkImage.naturalHeight || 1;
          const itemHeight = itemWidth / ratio;
          context.drawImage(this.watermarkImage, x - itemWidth / 2, y - itemHeight / 2, itemWidth, itemHeight);
        } else if (watermark.text.trim()) {
          if (watermark.stroke) context.strokeText(watermark.text, x, y);
          context.fillText(watermark.text, x, y);
        }
      };
      if (watermark.repeat) {
        const stepX = Math.max(fontSize * 2.2, width * watermark.spacingX / 100);
        const stepY = Math.max(fontSize * 1.7, height * watermark.spacingY / 100);
        context.translate(width / 2, height / 2);
        context.rotate(watermark.rotation * Math.PI / 180);
        const extent = Math.hypot(width, height);
        let row = 0;
        for (let y = -extent; y <= extent; y += stepY, row += 1) {
          const shift = watermark.stagger && row % 2 ? stepX / 2 : 0;
          for (let x = -extent; x <= extent; x += stepX) drawItem(x + shift, y);
        }
      } else {
        context.translate(width * watermark.x / 100, height * watermark.y / 100);
        context.rotate(watermark.rotation * Math.PI / 180);
        drawItem(0, 0);
      }
      context.restore();
    }

    async toBlob() {
      const canvas = document.createElement("canvas");
      this.render(canvas);
      const mime = this.state.output.mime;
      let blob;
      if (mime === "image/gif") blob = canvasToGif(canvas);
      else if (mime === "image/x-icon") blob = await canvasToIco(canvas);
      else if (mime === "application/pdf") blob = await buildPdfFromCanvases([canvas]);
      else {
        const quality = mime === "image/png" ? undefined : clamp(this.state.output.quality, 0.1, 1);
        blob = await canvasToBlob(canvas, mime, quality);
      }
      if (!blob) throw new Error(`${labelForMime(mime)} çıktısı tarayıcı tarafından oluşturulamadı.`);
      return { blob, canvas, dimensions: { width: canvas.width, height: canvas.height } };
    }

    extractPalette(count = 6) {
      if (!this.image) return [];
      const canvas = document.createElement("canvas");
      const scale = Math.min(96 / this.originalWidth, 96 / this.originalHeight, 1);
      canvas.width = Math.max(1, Math.round(this.originalWidth * scale));
      canvas.height = Math.max(1, Math.round(this.originalHeight * scale));
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(this.image, 0, 0, canvas.width, canvas.height);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Map();
      for (let offset = 0; offset < data.length; offset += 16) {
        if (data[offset + 3] < 100) continue;
        const red = Math.min(255, Math.round(data[offset] / 24) * 24);
        const green = Math.min(255, Math.round(data[offset + 1] / 24) * 24);
        const blue = Math.min(255, Math.round(data[offset + 2] / 24) * 24);
        const key = `${red},${green},${blue}`;
        colors.set(key, (colors.get(key) || 0) + 1);
      }
      return [...colors.entries()].sort((a, b) => b[1] - a[1]).slice(0, count).map(([key]) => {
        const [red, green, blue] = key.split(",").map(Number);
        const hex = `#${[red, green, blue].map(value => value.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
        return { red, green, blue, hex };
      });
    }
  }

  const TOOL_TITLES = {
    convert: "Format Dönüştür",
    compress: "Görsel Sıkıştır",
    resize: "Boyutlandır",
    crop: "Serbest Kırp",
    rotate: "Döndür ve Çevir",
    effects: "Efekt ve Maske",
    watermark: "Filigran",
    social: "Sosyal Medya",
    favicon: "Favicon Oluştur",
    palette: "Renk Paleti"
  };
  const TOOL_NAMES = Object.keys(TOOL_TITLES);
  const SOCIAL_PRESETS = [
    { name: "Instagram gönderi", detail: "Kare paylaşım", width: 1080, height: 1080, ratio: "1:1", icon: "IG" },
    { name: "Instagram portre", detail: "Akış portresi", width: 1080, height: 1350, ratio: "4:5", icon: "IG" },
    { name: "Hikâye / Reels", detail: "Tam ekran dikey", width: 1080, height: 1920, ratio: "9:16", icon: "▯" },
    { name: "YouTube küçük resmi", detail: "Video kapağı", width: 1280, height: 720, ratio: "16:9", icon: "▶" },
    { name: "LinkedIn gönderi", detail: "Profesyonel paylaşım", width: 1200, height: 627, ratio: "1200:627", icon: "in" },
    { name: "X gönderi", detail: "Yatay görsel", width: 1600, height: 900, ratio: "16:9", icon: "X" },
    { name: "Profil fotoğrafı", detail: "Kare avatar", width: 800, height: 800, ratio: "1:1", icon: "●" }
  ];
  const effectRange = (label, path, value, min, max, step, suffix = "") => `
    <div class="field">
      <div class="field-label"><span>${label}</span><span data-value-for="${path}">${value}${suffix}</span></div>
      <div class="range-row">
        <input class="range-control" data-bind="${path}" data-number="true" data-suffix="${suffix}" type="range"
          min="${min}" max="${max}" step="${step}" value="${value}">
        <span class="range-value">${value}${suffix}</span>
      </div>
    </div>`;
  const qualityControl = state => {
    const value = Math.round(state.output.quality * 100);
    return effectRange("Dışa aktarma kalitesi", "output.quality", value, 10, 100, 1, "%")
      .replace('data-number="true"', 'data-number="true" data-divisor="100"');
  };
  const activeClass = (left, right) => left === right ? " active" : "";
  const rgbToHsl = ({ red, green, blue }) => {
    const r = red / 255;
    const g = green / 255;
    const b = blue / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let hue = 0;
    let saturation = 0;
    const lightness = (max + min) / 2;
    if (max !== min) {
      const delta = max - min;
      saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
      if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0);
      else if (max === g) hue = (b - r) / delta + 2;
      else hue = (r - g) / delta + 4;
      hue /= 6;
    }
    return `${Math.round(hue * 360)}°, ${Math.round(saturation * 100)}%, ${Math.round(lightness * 100)}%`;
  };
  const emptyToolMessage = () => `
    <div class="picker-info">Bu aracı kullanmak için çalışma alanına bir görsel ekle.</div>
    <button class="primary-action" data-action="browse-files" type="button" style="width:100%;margin-top:10px">Dosya seç</button>`;

  const formatChooser = (state, category) => {
    const categories = ["Görsel", "PDF", "Belge"];
    const options = category === "Belge"
      ? []
      : FORMAT_OPTIONS.filter(option => option.category === category && supportsCanvasMime(option.mime));
    const body = category === "Belge"
      ? `<div class="format-grid">
          <button class="format-option" data-action="open-doc-converter" type="button">
            <span class="format-icon">DOC</span>
            <span><b>Word → PDF</b><small>.docx dosyasını PDF'e çevir</small></span>
          </button>
          <button class="format-option" data-action="open-doc-converter" type="button">
            <span class="format-icon">PDF</span>
            <span><b>PDF → Word</b><small>Metin tabanlı PDF'i .docx yap</small></span>
          </button>
        </div>`
      : `<div class="format-grid">
          ${options.map(option => `
            <button class="format-option${activeClass(state.output.mime, option.mime)}" data-action="set-format" data-mime="${option.mime}" type="button">
              <span class="format-icon">${option.icon}</span>
              <span><b>${option.label}</b><small>${option.detail}</small></span>
            </button>`).join("")}
        </div>`;
    return `
      <div class="format-category-row">
        ${categories.map(name => `<button class="${activeClass(category, name)}" data-action="format-category" data-category="${name}" type="button">${name}</button>`).join("")}
      </div>
      ${body}
      <div class="format-support"><b>Giriş desteği:</b> PNG, JPG/JPEG, WebP, GIF (ilk kare), SVG, BMP, ICO ve tarayıcı destekliyorsa AVIF. Office, TIFF ve PDF içe aktarma sunucu/özel çözücü olmadan etkinleştirilmez (Belge sekmesindeki .docx ↔ .pdf dönüştürücü bağımsız çalışır).</div>`;
  };

  const renderPalettePanel = context => {
    const palette = context.palette?.length ? context.palette : [
      { red: 131, green: 103, blue: 255, hex: "#8367FF" },
      { red: 56, green: 211, blue: 255, hex: "#38D3FF" },
      { red: 184, green: 255, blue: 106, hex: "#B8FF6A" },
      { red: 17, green: 21, blue: 33, hex: "#111521" },
      { red: 244, green: 245, blue: 248, hex: "#F4F5F8" }
    ];
    const selected = palette[clamp(context.paletteIndex || 0, 0, palette.length - 1)];
    const colors = [0, 1, 2, 3, 4].map(index => palette[index % palette.length].hex);
    return `
      <section class="panel-section">
        <div class="panel-section-title"><h3>Baskın renkler</h3><button data-action="refresh-palette" type="button">Yenile</button></div>
        <div class="palette-list">
          ${palette.map((color, index) => `
            <div class="palette-color${index === context.paletteIndex ? " active" : ""}" data-action="select-palette" data-index="${index}" tabindex="0" role="button">
              <span class="palette-swatch" style="background:${color.hex}"></span>
              <code>${color.hex}</code>
              <button data-action="copy-value" data-value="${color.hex}" type="button">Kopyala</button>
            </div>`).join("")}
        </div>
      </section>
      <section class="panel-section">
        <div class="panel-section-title"><h3>Canlı palet örneği</h3></div>
        <div class="palette-preview" style="--p1:${colors[0]};--p2:${colors[1]};--p3:${colors[2]};--p4:${colors[3]};--p5:${colors[4]}">
          <span class="palette-preview-brand">PIXELFORGE</span>
          <div class="palette-preview-copy"><small>Yeni koleksiyon</small><b>Rengin ritmini yakala.</b><span>Paletin her değişiminde bu kompozisyon canlı olarak yenilenir.</span></div>
        </div>
        <div class="color-details">
          <div class="color-value"><span>HEX</span><code>${selected.hex}</code><button data-action="copy-value" data-value="${selected.hex}">Kopyala</button></div>
          <div class="color-value"><span>RGB</span><code>${selected.red}, ${selected.green}, ${selected.blue}</code><button data-action="copy-value" data-value="rgb(${selected.red}, ${selected.green}, ${selected.blue})">Kopyala</button></div>
          <div class="color-value"><span>HSL</span><code>${rgbToHsl(selected)}</code><button data-action="copy-value" data-value="hsl(${rgbToHsl(selected)})">Kopyala</button></div>
        </div>
      </section>
      <section class="panel-section">
        <div class="panel-section-title"><h3>Piksel seçici</h3></div>
        <div class="picker-info" id="pickerInfo">Önizleme üzerindeki bir noktaya dokunarak o pikselin HEX, RGB ve HSL değerini al.</div>
      </section>`;
  };

  const renderPanel = (tool, state, context) => {
    if (!context.hasImage && tool !== "convert") return emptyToolMessage();
    const panels = {
      convert: () => `
        <section class="panel-section">
          <div class="panel-section-title"><h3>Çıktı formatı</h3></div>
          ${formatChooser(state, context.formatCategory)}
        </section>
        <section class="panel-section">
          ${qualityControl(state)}
          <div class="field ${["image/jpeg", "image/gif", "application/pdf"].includes(state.output.mime) ? "" : "is-hidden"}">
            <div class="field-label"><span>Şeffaf alan rengi</span><span>${state.output.background.toUpperCase()}</span></div>
            <div class="color-row"><input class="color-input" data-bind="output.background" type="color" value="${state.output.background}"><input class="text-control" data-bind="output.background" value="${state.output.background}"></div>
          </div>
        </section>
        <section class="panel-section"><div class="section-note"><i>✓</i><span>Dönüştürme ve dışa aktarma cihazında yapılır. Dosyan bir sunucuya yüklenmez.</span></div></section>`,
      compress: () => `
        <section class="panel-section"><div class="panel-section-title"><h3>Sıkıştırma profili</h3></div>
          <div class="option-grid">
            ${[[.92,"Yüksek kalite","Fotoğraf ve tasarım"],[.78,"Dengeli","Web için ideal"],[.58,"Küçük dosya","Hızlı paylaşım"],[.38,"Çok küçük","Boyut öncelikli"]].map(([quality, name, detail]) =>
              `<button class="option-card${state.output.quality === quality ? " active" : ""}" data-action="quality-preset" data-quality="${quality}"><b>${name}</b><small>${detail}</small></button>`).join("")}
          </div>
        </section>
        <section class="panel-section">${qualityControl(state)}${formatChooser(state, context.formatCategory)}</section>
        <section class="panel-section"><div class="section-note"><i>i</i><span>PNG kayıpsızdır; kalite kaydırıcısı PNG boyutunu belirgin biçimde değiştirmez. Fotoğraflarda WebP, AVIF veya JPG seç.</span></div></section>`,
      resize: () => `
        <section class="panel-section"><div class="panel-section-title"><h3>Özel boyut</h3><button data-action="original-size">Orijinal</button></div>
          <div class="dual-input">
            <div class="input-with-unit"><input class="number-control" data-bind="output.width" data-number="true" type="number" min="1" max="16000" value="${state.output.width}"><span>px</span></div>
            <span>×</span>
            <div class="input-with-unit"><input class="number-control" data-bind="output.height" data-number="true" type="number" min="1" max="16000" value="${state.output.height}"><span>px</span></div>
          </div>
          <div class="toggle-row" style="margin-top:10px"><div><b>En-boy oranını koru</b><small>Diğer değer otomatik hesaplanır</small></div><button class="switch${context.lockAspect ? " active" : ""}" data-action="toggle-aspect"></button></div>
        </section>
        <section class="panel-section"><div class="panel-section-title"><h3>Hızlı ölçek</h3></div><div class="option-grid">
          ${[[.25,"%25"],[.5,"%50"],[.75,"%75"],[2,"2×"]].map(([scale, label]) => `<button class="option-card" data-action="scale" data-scale="${scale}"><b>${label}</b><small>${scale < 1 ? "Küçült" : "Büyüt"}</small></button>`).join("")}
        </div></section>
        <section class="panel-section"><div class="section-note"><i>✓</i><span>Yüksek kaliteli tarayıcı örneklemesi kullanılır. En uzun kenar 16.000 px, toplam çıktı 32 MP ile sınırlıdır.</span></div></section>`,
      crop: () => {
        const unitFactor = state.crop.unit === "cm" ? state.crop.dpi / 2.54 : state.crop.unit === "in" ? state.crop.dpi : 1;
        const shownWidth = (state.output.width / unitFactor).toFixed(state.crop.unit === "px" ? 0 : 2);
        const shownHeight = (state.output.height / unitFactor).toFixed(state.crop.unit === "px" ? 0 : 2);
        return `
          <section class="panel-section">
            <div class="panel-section-title"><h3>Kırpma oranı</h3><button class="action-button" data-action="toggle-crop-lock" type="button">${state.crop.lock ? "🔒 Oran kilitli" : "🔓 Oran serbest"}</button></div>
            <div class="option-grid">
              ${[["free","Serbest","Tutamaçlarla"],["1:1","1:1","Kare"],["4:3","4:3","Yatay"],["3:4","3:4","Dikey"],["16:9","16:9","Geniş"],["9:16","9:16","Hikâye"],["3:2","3:2","Fotoğraf"],["2:3","2:3","Portre"]].map(([ratio, name, detail]) =>
                `<button class="option-card${activeClass(state.crop.ratio, ratio)}" data-action="crop-ratio" data-ratio="${ratio}"><b>${name}</b><small>${detail}</small></button>`).join("")}
            </div>
          </section>
          <section class="panel-section">
            <div class="section-note"><i>↔</i><span>Çerçevenin içini sürükleyerek taşı; köşe ve kenar tutamaçlarıyla boyutlandır. İki parmak veya fare tekeri ile alanı yakınlaştır.</span></div>
            <div class="mini-actions" style="margin-top:8px"><button data-action="reset-crop">Kırpmayı sıfırla</button><button data-action="fit-crop">Oranı merkeze sığdır</button></div>
          </section>
          <section class="panel-section">
            <div class="panel-section-title"><h3>Özel çıktı ölçüsü</h3><button data-action="swap-dimensions">↔ Değiştir</button></div>
            <div class="segmented">
              ${[["px","Piksel"],["cm","Santimetre"],["in","İnç"]].map(([unit, name]) => `<button class="${activeClass(state.crop.unit, unit)}" data-action="crop-unit" data-unit="${unit}">${name}</button>`).join("")}
            </div>
            <div class="dual-input" style="margin-top:8px">
              <div class="input-with-unit"><input class="number-control" data-crop-dimension="width" data-number="true" type="number" min=".01" value="${shownWidth}"><span>${state.crop.unit}</span></div>
              <span>×</span>
              <div class="input-with-unit"><input class="number-control" data-crop-dimension="height" data-number="true" type="number" min=".01" value="${shownHeight}"><span>${state.crop.unit}</span></div>
            </div>
            <div class="field" style="margin-top:10px"><div class="field-label"><span>DPI</span><span>${state.crop.dpi}</span></div><select class="select-control" data-bind="crop.dpi" data-number="true">${[72,96,150,300].map(dpi => `<option value="${dpi}" ${state.crop.dpi === dpi ? "selected" : ""}>${dpi} DPI</option>`).join("")}</select></div>
          </section>`;
      },
      rotate: () => `
        <section class="panel-section"><div class="panel-section-title"><h3>Döndür</h3><span>${state.transform.rotation}°</span></div>
          <div class="rotation-buttons"><button data-action="rotate" data-deg="-90">↶</button><button data-action="rotate" data-deg="90">↷</button><button data-action="rotate-set" data-deg="180">180°</button><button data-action="rotate-set" data-deg="0">0°</button></div>
        </section>
        <section class="panel-section"><div class="panel-section-title"><h3>Çevir</h3></div><div class="option-grid">
          <button class="option-card${state.transform.flipX ? " active" : ""}" data-action="flip" data-axis="x"><b>↔ Yatay</b><small>Ayna görünümü</small></button>
          <button class="option-card${state.transform.flipY ? " active" : ""}" data-action="flip" data-axis="y"><b>↕ Dikey</b><small>Baş aşağı çevir</small></button>
        </div></section>`,
      effects: () => `
        <section class="panel-section"><div class="panel-section-title"><h3>Hazır görünüm</h3></div><div class="option-grid">
          ${[["original","Orijinal","Sıfırla"],["vivid","Canlı","Güçlü renk"],["mono","Mono","Siyah beyaz"],["warm","Sıcak","Altın ton"],["vintage","Vintage","Soluk film"],["cinematic","Sinematik","Soğuk gölge"],["dramatic","Dramatik","Yüksek kontrast"],["duotone","Duotone","İki ton hissi"]].map(([preset, name, detail]) =>
            `<button class="option-card" data-action="effect-preset" data-preset="${preset}"><b>${name}</b><small>${detail}</small></button>`).join("")}
        </div></section>
        <section class="panel-section">
          ${effectRange("Parlaklık","effects.brightness",state.effects.brightness,0,200,1,"%")}
          ${effectRange("Kontrast","effects.contrast",state.effects.contrast,0,200,1,"%")}
          ${effectRange("Doygunluk","effects.saturation",state.effects.saturation,0,200,1,"%")}
          ${effectRange("Pozlama","effects.exposure",state.effects.exposure,-100,100,1,"")}
          ${effectRange("Sıcaklık","effects.temperature",state.effects.temperature,-100,100,1,"")}
          ${effectRange("Ton","effects.hue",state.effects.hue,-180,180,1,"°")}
          ${effectRange("Gamma","effects.gamma",state.effects.gamma,.2,3,.05,"×")}
          ${effectRange("Gri ton","effects.grayscale",state.effects.grayscale,0,100,1,"%")}
          ${effectRange("Sepya","effects.sepia",state.effects.sepia,0,100,1,"%")}
          ${effectRange("Negatif","effects.invert",state.effects.invert,0,100,1,"%")}
          ${effectRange("Bulanıklık","effects.blur",state.effects.blur,0,12,.1,"px")}
          ${effectRange("Vinyet","effects.vignette",state.effects.vignette,0,100,1,"%")}
          ${effectRange("Gren","effects.grain",state.effects.grain,0,50,1,"%")}
          ${effectRange("Piksel / mozaik","effects.pixelate",state.effects.pixelate,0,30,1,"")}
          ${effectRange("Posterize","effects.posterize",state.effects.posterize,0,16,1,"")}
          ${effectRange("Gölgeler","effects.shadows",state.effects.shadows,-100,100,1,"")}
          ${effectRange("Parlak alanlar","effects.highlights",state.effects.highlights,-100,100,1,"")}
        </section>
        <section class="panel-section">
          <div class="toggle-row"><div><b>Bölgesel efekt</b><small>Efekti yalnızca maskeye uygula</small></div><button class="switch${state.selection.enabled ? " active" : ""}" data-action="toggle-selection"></button></div>
          <div class="${state.selection.enabled ? "" : "is-hidden"}">
            <div class="brush-tools" style="margin-top:10px">
              ${[["brush","Fırça"],["erase","Silgi"],["rectangle","Dikdörtgen"],["circle","Daire"]].map(([toolName, label]) => `<button class="${activeClass(state.selection.tool, toolName)}" data-action="selection-tool" data-tool="${toolName}">${label}</button>`).join("")}
            </div>
            <div style="margin-top:10px">${effectRange("Fırça boyutu","selection.brushSize",state.selection.brushSize,1,35,1,"%")}</div>
            ${effectRange("Fırça sertliği","selection.hardness",state.selection.hardness,5,100,1,"%")}
            <div class="mini-actions"><button data-action="invert-mask">Seçimi ters çevir</button><button data-action="clear-mask">Maskeyi temizle</button><button data-action="undo-mask">Maske geri al</button><button data-action="toggle-mask">${state.selection.visible ? "Maskeyi gizle" : "Maskeyi göster"}</button></div>
          </div>
        </section>`,
      watermark: () => `
        <section class="panel-section"><div class="toggle-row"><div><b>Filigranı göster</b><small>Canlı önizleme ve çıktı</small></div><button class="switch${state.watermark.enabled ? " active" : ""}" data-action="toggle-watermark"></button></div></section>
        <section class="panel-section">
          <div class="segmented"><button class="${activeClass(state.watermark.mode,"text")}" data-action="watermark-mode" data-mode="text">Metin</button><button class="${activeClass(state.watermark.mode,"image")}" data-action="watermark-mode" data-mode="image">Logo / görsel</button></div>
          <div class="${state.watermark.mode === "text" ? "" : "is-hidden"}" style="margin-top:10px">
            <div class="field"><div class="field-label"><span>Filigran metni</span></div><input class="text-control" data-bind="watermark.text" maxlength="100" value="${escapeHtml(state.watermark.text)}"></div>
            <div class="field"><div class="field-label"><span>Yazı tipi</span></div><select class="select-control" data-bind="watermark.font">
              ${["Inter, Arial, sans-serif","Georgia, serif","Courier New, monospace","Trebuchet MS, sans-serif"].map(font => `<option value="${font}" ${state.watermark.font === font ? "selected" : ""}>${font.split(",")[0]}</option>`).join("")}
            </select></div>
          </div>
          <button class="action-button full ${state.watermark.mode === "image" ? "" : "is-hidden"}" data-action="upload-watermark" type="button" style="margin-top:10px">Logo / görsel yükle</button>
          <div class="field" style="margin-top:10px"><div class="field-label"><span>Renk</span><span>${state.watermark.color.toUpperCase()}</span></div><div class="color-row"><input class="color-input" data-bind="watermark.color" type="color" value="${state.watermark.color}"><input class="text-control" data-bind="watermark.color" value="${state.watermark.color}"></div></div>
          ${effectRange("Boyut","watermark.size",state.watermark.size,1,30,.5,"%")}
          ${effectRange("Opaklık","watermark.opacity",state.watermark.opacity,5,100,1,"%")}
          ${effectRange("Döndürme","watermark.rotation",state.watermark.rotation,-180,180,1,"°")}
          <div class="mini-actions">
            <button data-action="toggle-watermark-shadow">${state.watermark.shadow ? "Gölge açık" : "Gölge kapalı"}</button>
            <button data-action="toggle-watermark-stroke">${state.watermark.stroke ? "Kenarlık açık" : "Kenarlık kapalı"}</button>
          </div>
        </section>
        <section class="panel-section">
          <div class="toggle-row"><div><b>Tekrarlanan filigran</b><small>Tüm yüzeyi metin veya logo ile kapla</small></div><button class="switch${state.watermark.repeat ? " active" : ""}" data-action="toggle-watermark-repeat"></button></div>
          <div class="${state.watermark.repeat ? "" : "is-hidden"}" style="margin-top:10px">
            ${effectRange("Yatay boşluk","watermark.spacingX",state.watermark.spacingX,8,60,1,"%")}
            ${effectRange("Dikey boşluk","watermark.spacingY",state.watermark.spacingY,8,60,1,"%")}
            <div class="toggle-row"><div><b>Satır kaydırma</b><small>Tekrarları şaşırtmalı dizer</small></div><button class="switch${state.watermark.stagger ? " active" : ""}" data-action="toggle-watermark-stagger"></button></div>
          </div>
          <div class="section-note" style="margin-top:10px"><i>↔</i><span>Tek filigranı önizleme üzerinde sürükleyerek taşı; fare tekeriyle veya boyut kaydırıcısıyla büyütüp küçült.</span></div>
        </section>`,
      social: () => `
        <section class="panel-section"><div class="panel-section-title"><h3>Hazır ölçüler</h3></div><div class="preset-list">
          ${SOCIAL_PRESETS.map(preset => `<button class="preset-item" data-action="social-preset" data-width="${preset.width}" data-height="${preset.height}" data-ratio="${preset.ratio}"><span class="preset-icon">${preset.icon}</span><span><b>${preset.name}</b><small>${preset.detail}</small></span><span>${preset.width} × ${preset.height}</span></button>`).join("")}
        </div></section>
        <section class="panel-section"><div class="section-note"><i>✓</i><span>Hazır ölçü görseli sıkıştırmaz; uygun oranlı kırpma çerçevesini merkeze yerleştirir.</span></div></section>`,
      favicon: () => `
        <section class="panel-section"><div class="panel-section-title"><h3>Favicon boyutu</h3></div><div class="option-grid">
          ${[16,32,48,64,128,180,192,256,512].map(size => `<button class="option-card" data-action="favicon-size" data-size="${size}"><b>${size} × ${size}</b><small>PNG favicon</small></button>`).join("")}
        </div></section>
        <section class="panel-section"><div class="panel-section-title"><h3>Format</h3></div><div class="segmented"><button class="${activeClass(state.output.mime,"image/png")}" data-action="set-format" data-mime="image/png">PNG</button><button class="${activeClass(state.output.mime,"image/webp")}" data-action="set-format" data-mime="image/webp">WebP</button><button class="${activeClass(state.output.mime,"image/x-icon")}" data-action="set-format" data-mime="image/x-icon">ICO</button></div></section>`,
      palette: () => renderPalettePanel(context)
    };
    return (panels[tool] || panels.convert)();
  };

  class StudioApp {
    constructor() {
      this.engine = new ImageEngine();
      this.history = new History();
      this.files = [];
      this.activeFileId = null;
      const requestedTool = new URLSearchParams(location.search).get("tool");
      this.activeTool = TOOL_NAMES.includes(requestedTool) ? requestedTool : "convert";
      this.lockAspect = true;
      this.viewMode = "after";
      this.zoomMode = "fit";
      this.zoom = 100;
      this.palette = [];
      this.paletteIndex = 0;
      this.formatCategory = "Görsel";
      this.estimatedSize = null;
      this.pendingExport = null;
      this.dragDepth = 0;
      this.renderQueued = false;
      this.exportCancelled = false;
      this.cropPointers = new Map();
      this.cropGesture = null;
      this.effectGesture = null;
      this.watermarkGesture = null;
      this.estimateDebounced = debounce(() => this.updateEstimate(), 280);
    }

    init() {
      this.cacheDom();
      this.initTheme();
      this.bindEvents();
      this.selectTool(this.activeTool, false);
      this.renderSettings();
      this.updateAvailability();
      this.updateHistoryButtons();
      this.updateFileTray();
    }

    cacheDom() {
      [
        "undoButton","redoButton","resetButton","exportTopButton","settingsContent","panelTitle",
        "fileInput","watermarkInput","browseButton","pasteButton","emptyState","previewStage",
        "previewCanvas","selectionOverlay","canvasChecker","canvasArea","dropOverlay","fileMeta",
        "beforeView","afterView","zoomOut","zoomIn","zoomValue","statusDimensions","statusFormat",
        "statusSize","renderStatus","exportSummary","sizeSaving","downloadButton","downloadHint",
        "toastRegion","exportModal","closeExportModal","exportPreviewCanvas","exportFilename",
        "modalDimensions","modalFormat","modalSize","confirmDownload","mobileClosePanel",
        "mobileToolsButton","pixelPicker","cropOverlay","cropBox","cropSizeLabel","cropActionBar","cropApplyBtn","cropUndoBtn","cropRedoBtn","cropResetBtn","batchKeepOriginalAspect","watermarkControl",
        "fileTray","fileTrayTitle","fileTrayCount","fileCards","addFilesButton","clearFilesButton",
        "downloadZipButton","downloadAllZipButton","downloadSeparateButton","mergePdfButton",
        "exportProgress","exportProgressLabel","exportProgressValue","exportProgressBar","cancelExportButton"
      ].forEach(id => { this[id] = document.getElementById(id); });
      this.settingsPanel = document.querySelector(".settings-panel");
      this.toolButtons = [...document.querySelectorAll(".tool-nav")];
    }

    initTheme() {
      let theme = null;
      try { theme = localStorage.getItem("pixelforge-theme"); } catch {}
      if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
      document.querySelectorAll("[data-theme-toggle]").forEach(button => button.addEventListener("click", () => {
        const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem("pixelforge-theme", next); } catch {}
      }));
    }

    bindEvents() {
      this.toolButtons.forEach(button => button.addEventListener("click", () => this.selectTool(button.dataset.tool)));
      this.browseButton.addEventListener("click", () => this.fileInput.click());
      this.addFilesButton.addEventListener("click", () => this.fileInput.click());
      this.fileInput.addEventListener("change", async () => {
        await this.addFiles([...this.fileInput.files]);
        this.fileInput.value = "";
      });
      this.watermarkInput.addEventListener("change", async () => {
        const [file] = this.watermarkInput.files;
        this.watermarkInput.value = "";
        if (!file) return;
        try {
          const normalized = await validateAndNormalizeFile(file);
          await this.engine.loadWatermark(normalized);
          this.commitHistory();
          this.renderSettings();
          this.scheduleRender();
          this.showToast("Filigran yüklendi", file.name);
        } catch (error) {
          this.showToast("Filigran yüklenemedi", error.message, "error");
        }
      });
      this.clearFilesButton.addEventListener("click", () => this.clearFiles());
      this.fileCards.addEventListener("click", event => {
        const remove = event.target.closest("[data-remove-file]");
        if (remove) {
          event.stopPropagation();
          this.removeFile(remove.dataset.removeFile);
          return;
        }
        const card = event.target.closest("[data-file-id]");
        if (card) this.activateFile(card.dataset.fileId);
      });
      this.fileCards.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const card = event.target.closest("[data-file-id]");
        if (!card || event.target.closest("[data-remove-file]")) return;
        event.preventDefault();
        this.activateFile(card.dataset.fileId);
      });
      this.pasteButton.addEventListener("click", () => this.readClipboard());
      window.addEventListener("paste", event => this.handlePaste(event));
      this.canvasArea.addEventListener("dragenter", event => this.handleDragEnter(event));
      this.canvasArea.addEventListener("dragstart", event => { if (event.target.closest?.(".canvas-checker, .crop-overlay")) event.preventDefault(); });
      this.canvasArea.addEventListener("dragover", event => { if (this.hasDraggedFiles(event)) event.preventDefault(); });
      this.canvasArea.addEventListener("dragleave", event => this.handleDragLeave(event));
      this.canvasArea.addEventListener("drop", event => this.handleDrop(event));
      this.undoButton.addEventListener("click", () => this.undo());
      this.redoButton.addEventListener("click", () => this.redo());
      this.cropApplyBtn?.addEventListener("click", () => this.confirmCrop());
      this.cropUndoBtn?.addEventListener("click", () => this.undo());
      this.cropRedoBtn?.addEventListener("click", () => this.redo());
      this.cropResetBtn?.addEventListener("click", () => {
        this.cropConfirmed = false;
        if (!this.engine.image) return;
        this.engine.state.crop = { ...this.engine.state.crop, x: 0, y: 0, width: 1, height: 1, ratio: "free", lock: false };
        this.engine.state.output.width = this.engine.originalWidth;
        this.engine.state.output.height = this.engine.originalHeight;
        this.socialCropActive = false;
      this.cropConfirmed = false;
        this.commitHistory();
        this.renderSettings();
        this.scheduleRender();
        this.showToast("Kırpma sıfırlandı", "Orijinal çerçeve geri yüklendi.");
      });
      this.resetButton.addEventListener("click", () => this.resetAll());
      this.exportTopButton.addEventListener("click", () => this.openExportModal());
      this.downloadButton.addEventListener("click", () => this.openExportModal());
      this.closeExportModal.addEventListener("click", () => this.hideExportModal());
      this.exportModal.addEventListener("click", event => {
        if (event.target === this.exportModal) this.hideExportModal();
      });
      this.confirmDownload.addEventListener("click", () => this.confirmExport());
      this.downloadZipButton.addEventListener("click", () => this.downloadCurrentZip());
      this.downloadAllZipButton.addEventListener("click", () => this.downloadAllZip());
      this.downloadSeparateButton.addEventListener("click", () => this.downloadSeparate());
      this.mergePdfButton.addEventListener("click", () => this.mergeAllPdf());
      this.cancelExportButton.addEventListener("click", () => { this.exportCancelled = true; });
      this.beforeView.addEventListener("click", () => this.setViewMode("before"));
      this.afterView.addEventListener("click", () => this.setViewMode("after"));
      this.zoomOut.addEventListener("click", () => this.changeZoom(-25));
      this.zoomIn.addEventListener("click", () => this.changeZoom(25));
      this.zoomValue.addEventListener("click", () => {
        this.zoomMode = "fit";
        this.applyPreviewSize();
      });
      this.previewCanvas.addEventListener("click", event => this.pickPixel(event));
      this.previewCanvas.addEventListener("pointerdown", event => this.startEffectGesture(event));
      this.previewCanvas.addEventListener("pointermove", event => this.moveEffectGesture(event));
      this.previewCanvas.addEventListener("pointerup", event => this.endEffectGesture(event));
      this.previewCanvas.addEventListener("pointercancel", event => this.endEffectGesture(event));
      this.previewCanvas.addEventListener("wheel", event => this.resizeWatermarkWithWheel(event), { passive: false });
      this.cropBox.addEventListener("pointerdown", event => this.startCropGesture(event));
      this.cropOverlay.addEventListener("pointermove", event => this.moveCropGesture(event));
      this.cropOverlay.addEventListener("pointerup", event => this.endCropGesture(event));
      this.cropOverlay.addEventListener("pointercancel", event => this.endCropGesture(event));
      this.cropOverlay.addEventListener("wheel", event => this.cropWithWheel(event), { passive: false });
      this.watermarkControl.addEventListener("pointerdown", event => this.startWatermarkGesture(event));
      this.watermarkControl.addEventListener("pointermove", event => this.moveWatermarkGesture(event));
      this.watermarkControl.addEventListener("pointerup", event => this.endWatermarkGesture(event));
      this.watermarkControl.addEventListener("pointercancel", event => this.endWatermarkGesture(event));
      this.mobileClosePanel.addEventListener("click", () => this.settingsPanel.classList.remove("open"));
      this.mobileToolsButton.addEventListener("click", () => this.settingsPanel.classList.toggle("open"));
      window.addEventListener("resize", debounce(() => this.applyPreviewSize(), 90));
      window.addEventListener("keydown", event => this.handleKeyboard(event));
      window.addEventListener("beforeunload", () => {
        this.engine.dispose();
        this.files.forEach(item => URL.revokeObjectURL(item.thumbnailUrl));
      });
    }

    currentFile() {
      return this.files.find(item => item.id === this.activeFileId) || null;
    }

    async addFiles(files) {
      if (!files.length) return;
      const slots = MAX_FILES - this.files.length;
      if (slots <= 0) {
        this.showToast("Dosya sınırı", `En fazla ${MAX_FILES} dosya eklenebilir.`, "error");
        return;
      }
      const accepted = files.slice(0, slots);
      const errors = [];
      this.setRenderStatus("Dosyalar doğrulanıyor…", true);
      for (const original of accepted) {
        try {
          const file = await validateAndNormalizeFile(original);
          const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          this.files.push({
            id,
            file,
            thumbnailUrl: URL.createObjectURL(file),
            status: "Hazır",
            error: "",
            state: null,
            meta: null
          });
        } catch (error) {
          errors.push(error.message);
        }
      }
      this.updateFileTray();
      if (!this.activeFileId && this.files.length) await this.activateFile(this.files[0].id);
      else if (this.files.length) this.fileTray.classList.remove("hidden");
      if (errors.length) this.showToast(`${errors.length} dosya reddedildi`, errors[0], "error");
      if (this.files.length) this.showToast("Dosyalar hazır", `${this.files.length} dosya kuyrukta.`);
      this.setRenderStatus("Hazır", false);
    }

    async activateFile(id) {
      if (id === this.activeFileId && this.engine.image) return;
      const next = this.files.find(item => item.id === id);
      if (!next) return;
      const current = this.currentFile();
      if (current && this.engine.image) current.state = clone(this.engine.state);
      const sharedFormat = this.engine.state.output.mime;
      try {
        next.status = "Açılıyor";
        this.updateFileTray();
        this.setRenderStatus("Görsel açılıyor…", true);
        const meta = await this.engine.loadFile(next.file);
        next.meta = meta;
        next.status = "Hazır";
        next.error = "";
        this.activeFileId = id;
        if (next.state) this.engine.state = clone(next.state);
        else this.engine.state.output.mime = sharedFormat;
        this.palette = this.engine.extractPalette(6);
        this.paletteIndex = 0;
        this.history.clear(this.engine.state);
        this.viewMode = "after";
        this.zoomMode = "fit";
        this.updateFileMeta(meta);
        this.emptyState.classList.add("hidden");
        this.previewStage.classList.remove("hidden");
        this.updateAvailability();
        this.updateHistoryButtons();
        this.renderSettings();
        this.updateFileTray();
        await this.renderPreview();
      } catch (error) {
        next.status = "Hata";
        next.error = error.message;
        this.updateFileTray();
        this.setRenderStatus("Hata", false);
        this.showToast("Görsel açılamadı", error.message, "error");
      }
    }

    async removeFile(id) {
      const index = this.files.findIndex(item => item.id === id);
      if (index < 0) return;
      const [removed] = this.files.splice(index, 1);
      URL.revokeObjectURL(removed.thumbnailUrl);
      const wasActive = id === this.activeFileId;
      if (wasActive) {
        this.activeFileId = null;
        this.engine.disposeImage();
        const next = this.files[Math.min(index, this.files.length - 1)];
        if (next) await this.activateFile(next.id);
        else this.showEmptyWorkspace();
      }
      this.updateFileTray();
    }

    clearFiles() {
      this.files.forEach(item => URL.revokeObjectURL(item.thumbnailUrl));
      this.files = [];
      this.activeFileId = null;
      this.engine.disposeImage();
      this.showEmptyWorkspace();
      this.updateFileTray();
      this.showToast("Dosyalar temizlendi", "Yükleme kuyruğu boşaltıldı.");
    }

    showEmptyWorkspace() {
      this.emptyState.classList.remove("hidden");
      this.previewStage.classList.add("hidden");
      this.fileMeta.innerHTML = '<span class="file-meta-empty">Henüz görsel seçilmedi</span>';
      this.palette = [];
      this.renderSettings();
      this.updateAvailability();
      this.updateHistoryButtons();
      this.statusDimensions.textContent = "—";
      this.statusFormat.textContent = "—";
      this.statusSize.textContent = "—";
    }

    updateFileTray() {
      const visible = this.files.length > 0;
      this.fileTray.classList.toggle("hidden", !visible);
      this.previewStage?.classList.toggle("has-file-tray-space", visible);
      this.settingsScroll?.classList.toggle("has-file-tray-space", visible);
      this.fileTrayCount.textContent = visible ? `${this.files.length} / ${MAX_FILES}` : "";
      this.fileCards.innerHTML = this.files.map(item => `
        <div class="file-card${item.id === this.activeFileId ? " active" : ""}" data-file-id="${item.id}" role="button" tabindex="0" title="${escapeHtml(item.error || item.file.name)}">
          <img class="file-thumb" src="${item.thumbnailUrl}" alt="">
          <span class="file-card-copy"><b>${escapeHtml(item.file.name)}</b><small>${escapeHtml(item.file.type.replace("image/", "").toUpperCase())} · ${formatBytes(item.file.size)}</small><small class="file-state${item.status === "Hata" ? " error" : ""}">${escapeHtml(item.status)}</small></span>
          <button class="remove-file" data-remove-file="${item.id}" type="button" aria-label="${escapeHtml(item.file.name)} dosyasını sil">×</button>
        </div>`).join("");
      this.applyPreviewSize();
    }

    updateFileMeta(meta) {
      this.fileMeta.replaceChildren();
      const name = document.createElement("span");
      name.className = "file-meta-name";
      name.textContent = meta.name;
      const badge = document.createElement("span");
      badge.className = "file-meta-badge";
      badge.textContent = (meta.type.split("/")[1] || "image").replace("jpeg", "jpg");
      const dimensions = document.createElement("span");
      dimensions.textContent = `${meta.width} × ${meta.height}`;
      const size = document.createElement("span");
      size.textContent = formatBytes(meta.size);
      this.fileMeta.append(name, badge, dimensions, size);
    }

    selectTool(tool, openMobile = true) {
      if (!TOOL_NAMES.includes(tool)) return;
      this.activeTool = tool;
      if (tool === "crop") this.cropConfirmed = false;
      if (tool === "social" && this.engine?.state?.crop?.lock) this.socialCropActive = true;
      this.toolButtons.forEach(button => button.classList.toggle("active", button.dataset.tool === tool));
      this.panelTitle.textContent = TOOL_TITLES[tool];
      this.renderSettings();
      this.scheduleRender();
      if (openMobile && window.innerWidth <= 760) this.settingsPanel.classList.add("open");
    }

    renderSettings() {
      this.settingsContent.innerHTML = renderPanel(this.activeTool, this.engine.state, {
        hasImage: Boolean(this.engine.image),
        lockAspect: this.lockAspect,
        palette: this.palette,
        paletteIndex: this.paletteIndex,
        formatCategory: this.formatCategory
      });
      this.bindSettingsEvents();
    }

    bindSettingsEvents() {
      this.settingsContent.querySelectorAll("[data-bind]").forEach(control => {
        control.addEventListener("input", event => this.handleBoundInput(event));
        control.addEventListener("change", () => this.commitHistory());
      });
      this.settingsContent.querySelectorAll("[data-crop-dimension]").forEach(control => {
        control.addEventListener("change", event => this.handleCropDimension(event));
      });
      this.settingsContent.querySelectorAll("[data-action]").forEach(control => {
        control.addEventListener("click", event => {
          const nestedCopy = event.target.closest("[data-action='copy-value']");
          if (nestedCopy && control.dataset.action === "select-palette") return;
          this.handlePanelAction(control);
        });
        if (control.getAttribute("role") === "button") {
          control.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              this.handlePanelAction(control);
            }
          });
        }
      });
    }

    handleBoundInput(event) {
      const control = event.currentTarget;
      const path = control.dataset.bind;
      let value = control.value;
      const oldWidth = this.engine.state.output.width || 1;
      const oldHeight = this.engine.state.output.height || 1;
      if (control.dataset.number === "true") {
        value = Number(value);
        if (!Number.isFinite(value)) return;
        if (control.dataset.divisor) value /= Number(control.dataset.divisor);
      }
      if ((path.endsWith("color") || path.endsWith("background")) && control.type === "text" && !/^#[0-9a-f]{6}$/i.test(value)) return;
      setPath(this.engine.state, path, value);
      if (this.lockAspect && (path === "output.width" || path === "output.height") && oldWidth > 0 && oldHeight > 0) {
        const ratio = oldWidth / oldHeight;
        if (path === "output.width") this.engine.state.output.height = Math.max(1, Math.round(Number(value) / ratio));
        else this.engine.state.output.width = Math.max(1, Math.round(Number(value) * ratio));
        this.syncDimensionInputs();
      }
      this.syncBoundControls(path, value);
      this.updateInlineValue(control);
      this.scheduleRender();
    }

    syncBoundControls(path, value) {
      this.settingsContent.querySelectorAll(`[data-bind="${path}"]`).forEach(control => {
        let shown = value;
        if (control.dataset.divisor) shown = Number(value) * Number(control.dataset.divisor);
        if (String(control.value) !== String(shown)) control.value = shown;
      });
    }

    syncDimensionInputs() {
      ["output.width", "output.height"].forEach(path => {
        const control = this.settingsContent.querySelector(`[data-bind="${path}"]`);
        if (control) control.value = getPath(this.engine.state, path);
      });
    }

    updateInlineValue(control) {
      const field = control.closest(".field");
      if (!field) return;
      const raw = control.dataset.divisor ? Number(control.value) : getPath(this.engine.state, control.dataset.bind);
      const shown = `${raw}${control.dataset.suffix || ""}`;
      const range = field.querySelector(".range-value");
      const label = field.querySelector(`[data-value-for="${control.dataset.bind}"]`);
      if (range) range.textContent = shown;
      if (label) label.textContent = shown;
    }

    async handlePanelAction(control) {
      const action = control.dataset.action;
      let rerender = true;
      let commit = true;
      switch (action) {
        case "browse-files":
          this.fileInput.click(); rerender = false; commit = false; break;
        case "open-doc-converter":
          window.openDocConverterModal?.();
          rerender = false;
          commit = false;
          break;
        case "format-category":
          this.formatCategory = control.dataset.category; commit = false; break;
        case "set-format": {
          const mime = control.dataset.mime;
          if (!supportsCanvasMime(mime)) {
            this.showToast("Format desteklenmiyor", `${labelForMime(mime)} çıktısı bu tarayıcıda üretilemiyor.`, "error");
            return;
          }
          this.engine.state.output.mime = mime;
          this.formatCategory = mime === "application/pdf" ? "PDF" : "Görsel";
          if (mime === "image/x-icon" && this.engine.image) {
            this.engine.state.output.width = Math.min(256, this.engine.originalWidth);
            this.engine.state.output.height = Math.min(256, this.engine.originalHeight);
            this.applyCropRatio("1:1");
          }
          break;
        }
        case "quality-preset":
          this.engine.state.output.quality = Number(control.dataset.quality); break;
        case "original-size":
          this.engine.state.output.width = this.engine.originalWidth;
          this.engine.state.output.height = this.engine.originalHeight;
          break;
        case "toggle-aspect":
          this.lockAspect = !this.lockAspect; commit = false; break;
        case "scale":
          this.engine.state.output.width = Math.max(1, Math.round(this.engine.originalWidth * Number(control.dataset.scale)));
          this.engine.state.output.height = Math.max(1, Math.round(this.engine.originalHeight * Number(control.dataset.scale)));
          break;
        case "crop-ratio":
          this.applyCropRatio(control.dataset.ratio); break;
        case "toggle-crop-lock":
          this.engine.state.crop.lock = !this.engine.state.crop.lock; break;
        case "crop-unit":
          this.engine.state.crop.unit = control.dataset.unit; break;
        case "swap-dimensions": {
          const width = this.engine.state.output.width;
          this.engine.state.output.width = this.engine.state.output.height;
          this.engine.state.output.height = width;
          break;
        }
        case "reset-crop":
          this.engine.state.crop = { ...this.engine.state.crop, ratio: "free", lock: false, x: 0, y: 0, width: 1, height: 1 };
          this.engine.state.output.width = this.engine.originalWidth;
          this.engine.state.output.height = this.engine.originalHeight;
          break;
        case "fit-crop":
          this.applyCropRatio(this.engine.state.crop.ratio); break;
        case "rotate":
          this.engine.state.transform.rotation = this.normalizeRotation(this.engine.state.transform.rotation + Number(control.dataset.deg)); break;
        case "rotate-set":
          this.engine.state.transform.rotation = Number(control.dataset.deg); break;
        case "flip":
          this.engine.state.transform[control.dataset.axis === "x" ? "flipX" : "flipY"] = !this.engine.state.transform[control.dataset.axis === "x" ? "flipX" : "flipY"]; break;
        case "effect-preset":
          this.applyEffectPreset(control.dataset.preset); break;
        case "toggle-selection":
          this.engine.state.selection.enabled = !this.engine.state.selection.enabled; break;
        case "selection-tool":
          this.engine.state.selection.tool = control.dataset.tool; commit = false; break;
        case "clear-mask":
          this.engine.clearMask(); commit = false; break;
        case "invert-mask":
          this.engine.invertMask(); commit = false; break;
        case "undo-mask":
          await this.engine.undoMask(); commit = false; break;
        case "toggle-mask":
          this.engine.state.selection.visible = !this.engine.state.selection.visible; break;
        case "toggle-watermark":
          this.engine.state.watermark.enabled = !this.engine.state.watermark.enabled; break;
        case "watermark-mode":
          this.engine.state.watermark.mode = control.dataset.mode; break;
        case "upload-watermark":
          this.watermarkInput.click(); rerender = false; commit = false; break;
        case "toggle-watermark-shadow":
          this.engine.state.watermark.shadow = !this.engine.state.watermark.shadow; break;
        case "toggle-watermark-stroke":
          this.engine.state.watermark.stroke = !this.engine.state.watermark.stroke; break;
        case "toggle-watermark-repeat":
          this.engine.state.watermark.repeat = !this.engine.state.watermark.repeat; break;
        case "toggle-watermark-stagger":
          this.engine.state.watermark.stagger = !this.engine.state.watermark.stagger; break;
        case "social-preset":
          this.engine.state.output.width = Number(control.dataset.width);
          this.engine.state.output.height = Number(control.dataset.height);
          this.applyCropRatio(control.dataset.ratio, false);
          this.socialCropActive = true;
          this.cropConfirmed = false;
          this.showToast("Kırpma alanı hazır", `${control.dataset.width} × ${control.dataset.height} — alanı sürükle ve ✓ Uygula`);
          break;
        case "favicon-size": {
          const size = Number(control.dataset.size);
          this.engine.state.output.width = size;
          this.engine.state.output.height = size;
          this.engine.state.output.mime = "image/png";
          this.applyCropRatio("1:1", false);
          break;
        }
        case "refresh-palette":
          this.palette = this.engine.extractPalette(6);
          this.paletteIndex = 0;
          commit = false;
          break;
        case "select-palette":
          this.paletteIndex = Number(control.dataset.index);
          commit = false;
          break;
        case "copy-value":
          await this.copyText(control.dataset.value);
          this.showToast("Değer kopyalandı", control.dataset.value);
          rerender = false;
          commit = false;
          break;
        default:
          rerender = false; commit = false;
      }
      if (commit && this.engine.image) this.commitHistory();
      if (rerender) this.renderSettings();
      if (!["format-category", "open-doc-converter", "select-palette", "copy-value", "browse-files", "upload-watermark"].includes(action)) this.scheduleRender();
    }

    handleCropDimension(event) {
      const control = event.currentTarget;
      const value = Number(control.value);
      if (!Number.isFinite(value) || value <= 0) return;
      const crop = this.engine.state.crop;
      const factor = crop.unit === "cm" ? crop.dpi / 2.54 : crop.unit === "in" ? crop.dpi : 1;
      const pixels = clamp(Math.round(value * factor), 1, 16000);
      const dimension = control.dataset.cropDimension;
      const oldRatio = this.engine.state.output.width / Math.max(1, this.engine.state.output.height);
      this.engine.state.output[dimension] = pixels;
      if (crop.lock) {
        if (dimension === "width") this.engine.state.output.height = Math.max(1, Math.round(pixels / oldRatio));
        else this.engine.state.output.width = Math.max(1, Math.round(pixels * oldRatio));
      }
      this.commitHistory();
      this.renderSettings();
      this.scheduleRender();
    }

    applyCropRatio(ratio, updateOutput = true) {
      this.cropConfirmed = false;
      const crop = this.engine.state.crop;
      crop.ratio = ratio;
      if (ratio === "free") {
        crop.lock = false;
        return;
      }
      crop.lock = true;
      const target = this.engine.ratioValue(ratio);
      const imageRatio = this.engine.originalWidth / this.engine.originalHeight;
      if (imageRatio > target) {
        crop.height = 1;
        crop.width = target / imageRatio;
      } else {
        crop.width = 1;
        crop.height = imageRatio / target;
      }
      crop.x = (1 - crop.width) / 2;
      crop.y = (1 - crop.height) / 2;
      if (updateOutput) {
        this.engine.state.output.width = Math.max(1, Math.round(crop.width * this.engine.originalWidth));
        this.engine.state.output.height = Math.max(1, Math.round(crop.height * this.engine.originalHeight));
      }
    }

    applyEffectPreset(preset) {
      const original = { ...DEFAULT_EFFECTS };
      const presets = {
        original,
        vivid: { ...original, brightness: 104, contrast: 114, saturation: 138 },
        mono: { ...original, brightness: 102, contrast: 115, saturation: 0, grayscale: 100 },
        warm: { ...original, brightness: 104, contrast: 98, saturation: 112, temperature: 30, sepia: 10 },
        vintage: { ...original, brightness: 108, contrast: 88, saturation: 76, sepia: 24, grain: 8, vignette: 28 },
        cinematic: { ...original, contrast: 122, saturation: 86, temperature: -18, shadows: 18, highlights: -14, vignette: 18 },
        dramatic: { ...original, brightness: 94, contrast: 142, saturation: 118, vignette: 24 },
        duotone: { ...original, contrast: 128, saturation: 70, hue: 34, posterize: 4, vignette: 12 }
      };
      this.engine.state.effects = { ...(presets[preset] || original) };
    }

    normalizeRotation(value) {
      return ((value % 360) + 360) % 360;
    }

    scheduleRender() {
      if (!this.engine.image || this.renderQueued) return;
      this.renderQueued = true;
      requestAnimationFrame(async () => {
        this.renderQueued = false;
        await this.renderPreview();
      });
    }

    async renderPreview() {
      if (!this.engine.image) return;
      try {
        this.setRenderStatus("İşleniyor…", true);
        const maxDimension = Math.min(2000, Math.max(1000, window.devicePixelRatio * 1100));
        const cropPreview = this.isCropModeActive();
        this.lastRenderResult = this.engine.render(this.previewCanvas, {
          maxDimension,
          original: this.viewMode === "before",
          cropPreview
        });
        this.selectionOverlay.width = this.previewCanvas.width;
        this.selectionOverlay.height = this.previewCanvas.height;
        if (this.activeTool === "effects" && this.viewMode === "after") this.engine.renderMaskOverlay(this.selectionOverlay, false);
        else this.selectionOverlay.getContext("2d").clearRect(0, 0, this.selectionOverlay.width, this.selectionOverlay.height);
        this.applyPreviewSize();
        this.updateStatus();
        this.syncInteractiveOverlays();
        this.estimateDebounced();
        this.setRenderStatus("Hazır", false);
      } catch (error) {
        this.setRenderStatus("Hata", false);
        this.showToast("Önizleme oluşturulamadı", error.message, "error");
      }
    }

    applyPreviewSize() {
      if (!this.engine.image || !this.previewCanvas.width) return;
      const traySpace = this.fileTray.classList.contains("hidden") ? 0 : this.fileTray.offsetHeight + 14;
      const availableWidth = Math.max(100, this.canvasArea.clientWidth - 54);
      const availableHeight = Math.max(100, this.canvasArea.clientHeight - 54 - traySpace);
      const scale = this.zoomMode === "fit"
        ? Math.min(availableWidth / this.previewCanvas.width, availableHeight / this.previewCanvas.height, 1)
        : this.zoom / 100;
      const width = Math.max(1, Math.round(this.previewCanvas.width * scale));
      const height = Math.max(1, Math.round(this.previewCanvas.height * scale));
      this.previewCanvas.style.width = `${width}px`;
      this.previewCanvas.style.height = `${height}px`;
      this.canvasChecker.style.width = `${width}px`;
      this.canvasChecker.style.height = `${height}px`;
      this.zoomValue.textContent = this.zoomMode === "fit" ? "Fit" : `${this.zoom}%`;
      this.syncInteractiveOverlays();
    }

    syncInteractiveOverlays() {
      if (!this.engine.image) return;
      const showCrop = this.isCropModeActive() && this.viewMode === "after";
      this.cropOverlay.classList.toggle("visible", showCrop);
      this.cropOverlay.setAttribute("aria-hidden", showCrop ? "false" : "true");
      if (this.cropActionBar) {
        this.cropActionBar.classList.toggle("hidden", !showCrop);
        if (this.cropUndoBtn) this.cropUndoBtn.disabled = !this.history.canUndo();
        if (this.cropRedoBtn) this.cropRedoBtn.disabled = !this.history.canRedo();
      }
      if (showCrop) {
        const crop = this.engine.state.crop;
        this.cropBox.style.left = `${crop.x * 100}%`;
        this.cropBox.style.top = `${crop.y * 100}%`;
        this.cropBox.style.width = `${crop.width * 100}%`;
        this.cropBox.style.height = `${crop.height * 100}%`;
        this.cropSizeLabel.textContent = `${Math.round(crop.width * this.engine.originalWidth)} × ${Math.round(crop.height * this.engine.originalHeight)}`;
      }
      const watermark = this.engine.state.watermark;
      const showWatermark = this.activeTool === "watermark" && this.viewMode === "after" && watermark.enabled && !watermark.repeat;
      this.watermarkControl.classList.toggle("visible", showWatermark);
      this.watermarkControl.setAttribute("aria-hidden", showWatermark ? "false" : "true");
      if (showWatermark) {
        const width = watermark.mode === "image" ? watermark.size * 3.2 : Math.max(12, watermark.size * Math.min(6, Math.max(2, watermark.text.length / 3)));
        const height = Math.max(7, watermark.size * 1.6);
        this.watermarkControl.style.left = `${watermark.x}%`;
        this.watermarkControl.style.top = `${watermark.y}%`;
        this.watermarkControl.style.width = `${clamp(width, 10, 78)}%`;
        this.watermarkControl.style.height = `${clamp(height, 6, 42)}%`;
        this.watermarkControl.style.transform = `translate(-50%,-50%) rotate(${watermark.rotation}deg)`;
      }
    }

    changeZoom(delta) {
      if (!this.engine.image) return;
      if (this.zoomMode === "fit") {
        const availableWidth = Math.max(100, this.canvasArea.clientWidth - 54);
        const availableHeight = Math.max(100, this.canvasArea.clientHeight - 54);
        const fit = Math.min(availableWidth / this.previewCanvas.width, availableHeight / this.previewCanvas.height, 1);
        this.zoom = Math.max(25, Math.round(fit * 100 / 25) * 25);
        this.zoomMode = "manual";
      }
      this.zoom = clamp(this.zoom + delta, 25, 300);
      this.applyPreviewSize();
    }

    setViewMode(mode) {
      if (!this.engine.image) return;
      this.viewMode = mode;
      this.beforeView.classList.toggle("active", mode === "before");
      this.afterView.classList.toggle("active", mode === "after");
      this.renderPreview();
    }

    updateStatus() {
      const dimensions = this.viewMode === "before"
        ? { width: this.engine.originalWidth, height: this.engine.originalHeight }
        : this.engine.getFinalDimensions();
      this.statusDimensions.textContent = `${dimensions.width} × ${dimensions.height}`;
      this.statusFormat.textContent = this.viewMode === "before" ? "ORİJİNAL" : labelForMime(this.engine.state.output.mime);
      this.exportSummary.textContent = `${labelForMime(this.engine.state.output.mime)} · ${dimensions.width}×${dimensions.height}`;
      this.downloadHint.textContent = `${this.files.length > 1 ? `${this.files.length} dosya · ` : ""}${dimensions.width} × ${dimensions.height} piksel`;
    }

    async updateEstimate() {
      if (!this.engine.image) return;
      try {
        const canvas = document.createElement("canvas");
        this.engine.render(canvas, { maxDimension: 900 });
        const mime = this.engine.state.output.mime;
        let blob;
        if (mime === "image/gif") blob = canvasToGif(canvas);
        else if (mime === "application/pdf") blob = await buildPdfFromCanvases([canvas]);
        else if (mime === "image/x-icon") blob = await canvasToIco(canvas);
        else blob = await canvasToBlob(canvas, mime, mime === "image/png" ? undefined : this.engine.state.output.quality);
        this.estimatedSize = blob?.size || null;
        const final = this.engine.getFinalDimensions();
        const previewPixels = canvas.width * canvas.height;
        const finalPixels = final.width * final.height;
        const estimate = blob ? Math.round(blob.size * (previewPixels ? finalPixels / previewPixels : 1)) : null;
        this.statusSize.textContent = estimate ? `~ ${formatBytes(estimate)}` : "—";
        this.exportSummary.textContent = `${labelForMime(mime)} · ${estimate ? `~${formatBytes(estimate)}` : "—"}`;
        const originalSize = this.engine.file?.size || 0;
        const saving = originalSize && estimate ? Math.round((1 - estimate / originalSize) * 100) : 0;
        this.sizeSaving.textContent = saving > 0 ? `%${saving} daha küçük` : "";
      } catch {
        this.statusSize.textContent = "—";
      }
    }

    setRenderStatus(text, busy) {
      this.renderStatus.replaceChildren();
      const dot = document.createElement("i");
      dot.style.background = busy ? "#ffc75b" : "#70dc7e";
      this.renderStatus.append(dot, document.createTextNode(` ${text}`));
      this.renderStatus.classList.toggle("status-busy", busy);
    }

    updateAvailability() {
      const available = Boolean(this.engine.image);
      [this.resetButton, this.exportTopButton, this.downloadButton, this.beforeView, this.zoomOut, this.zoomIn, this.zoomValue]
        .forEach(button => { button.disabled = !available; });
      this.downloadHint.textContent = available ? "Çıktı hazırlanabilir" : "Önce bir görsel seç";
    }

    commitHistory() {
      if (!this.engine.image) return;
      this.history.push(this.engine.state);
      const current = this.currentFile();
      if (current) current.state = clone(this.engine.state);
      this.updateHistoryButtons();
    }

    updateHistoryButtons() {
      this.undoButton.disabled = !this.history.canUndo();
      this.redoButton.disabled = !this.history.canRedo();
    }

    isCropModeActive() {
      return ((this.activeTool === "crop" && !this.cropConfirmed) || (this.activeTool === "social" && this.socialCropActive)) && this.viewMode !== "before";
    }

    confirmCrop() {
      if (!this.engine.image) return;
      const crop = this.engine.state.crop;
      if (this.activeTool === "crop") {
        this.engine.state.output.width = Math.max(1, Math.round(crop.width * this.engine.originalWidth));
        this.engine.state.output.height = Math.max(1, Math.round(crop.height * this.engine.originalHeight));
      }
      this.cropConfirmed = true;
      this.socialCropActive = false;
      this.commitHistory();
      this.renderSettings();
      this.scheduleRender();
      this.showToast("Kırpma uygulandı", `${this.engine.state.output.width} × ${this.engine.state.output.height} piksel`);
    }

    undo() {
      const state = this.history.undo();
      if (!state) return;
      this.engine.state = state;
      this.renderSettings();
      this.updateHistoryButtons();
      this.scheduleRender();
    }

    redo() {
      const state = this.history.redo();
      if (!state) return;
      this.engine.state = state;
      this.renderSettings();
      this.updateHistoryButtons();
      this.scheduleRender();
    }

    resetAll() {
      if (!this.engine.image) return;
      this.engine.reset();
      this.palette = this.engine.extractPalette(6);
      this.paletteIndex = 0;
      this.history.clear(this.engine.state);
      this.commitHistory();
      this.renderSettings();
      this.scheduleRender();
      this.showToast("Ayarlar sıfırlandı", "Görsel orijinal ayarlarına döndü.");
    }

    pointerInCanvas(event) {
      const rect = this.previewCanvas.getBoundingClientRect();
      const displayX = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      const displayY = clamp((event.clientY - rect.top) / rect.height, 0, 1);
      const source = this.engine.getSourceRect(false);
      return {
        x: clamp((source.x + displayX * source.width) / this.engine.originalWidth, 0, 1),
        y: clamp((source.y + displayY * source.height) / this.engine.originalHeight, 0, 1)
      };
    }

    startEffectGesture(event) {
      if (this.activeTool !== "effects" || !this.engine.state.selection.enabled || this.viewMode !== "after") return;
      event.preventDefault();
      this.previewCanvas.setPointerCapture(event.pointerId);
      const point = this.pointerInCanvas(event);
      const tool = this.engine.state.selection.tool;
      this.effectGesture = { pointerId: event.pointerId, start: point, last: point, tool };
      if (tool === "brush" || tool === "erase") {
        this.engine.saveMaskSnapshot();
        this.engine.paintMask(point.x, point.y, tool === "erase");
        this.scheduleRender();
      }
    }

    moveEffectGesture(event) {
      if (!this.effectGesture || this.effectGesture.pointerId !== event.pointerId) return;
      event.preventDefault();
      const point = this.pointerInCanvas(event);
      const { tool } = this.effectGesture;
      if (tool === "brush" || tool === "erase") {
        const previous = this.effectGesture.last;
        const distance = Math.hypot(point.x - previous.x, point.y - previous.y);
        const steps = Math.max(1, Math.ceil(distance * 80));
        for (let step = 1; step <= steps; step += 1) {
          const x = previous.x + (point.x - previous.x) * step / steps;
          const y = previous.y + (point.y - previous.y) * step / steps;
          this.engine.paintMask(x, y, tool === "erase");
        }
        this.effectGesture.last = point;
        this.scheduleRender();
      }
    }

    endEffectGesture(event) {
      if (!this.effectGesture || this.effectGesture.pointerId !== event.pointerId) return;
      const point = this.pointerInCanvas(event);
      const { tool, start } = this.effectGesture;
      if (tool === "rectangle" || tool === "circle") this.engine.drawMaskShape(tool, start.x, start.y, point.x, point.y);
      this.effectGesture = null;
      this.scheduleRender();
    }

    cropPoint(event) {
      const rect = this.cropOverlay.getBoundingClientRect();
      return { x: clamp((event.clientX - rect.left) / rect.width, 0, 1), y: clamp((event.clientY - rect.top) / rect.height, 0, 1) };
    }

    startCropGesture(event) {
      if (!this.isCropModeActive()) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      try { this.cropOverlay.setPointerCapture(event.pointerId); } catch {}
      const point = this.cropPoint(event);
      this.cropPointers.set(event.pointerId, point);
      const crop = this.engine.state.crop;
      if (this.cropPointers.size === 1) {
        this.cropGesture = {
          pointerId: event.pointerId,
          start: point,
          initial: { x: crop.x, y: crop.y, width: crop.width, height: crop.height },
          operation: event.target.dataset.cropHandle || "move"
        };
      } else if (this.cropPointers.size === 2) {
        const [first, second] = [...this.cropPointers.values()];
        this.cropGesture = {
          pinch: true,
          distance: Math.hypot(first.x - second.x, first.y - second.y),
          initial: { x: crop.x, y: crop.y, width: crop.width, height: crop.height }
        };
      }
    }

    moveCropGesture(event) {
      if (!this.cropPointers.has(event.pointerId) || !this.cropGesture) return;
      event.preventDefault();
      const point = this.cropPoint(event);
      this.cropPointers.set(event.pointerId, point);
      if (this.cropPointers.size >= 2 && this.cropGesture.pinch) {
        const [first, second] = [...this.cropPointers.values()];
        const distance = Math.max(.001, Math.hypot(first.x - second.x, first.y - second.y));
        const scale = this.cropGesture.distance / distance;
        this.scaleCropRect(scale, this.cropGesture.initial);
        return;
      }
      if (this.cropGesture.pointerId !== event.pointerId) return;
      const dx = point.x - this.cropGesture.start.x;
      const dy = point.y - this.cropGesture.start.y;
      const initial = this.cropGesture.initial;
      if (this.cropGesture.operation === "move") {
        this.setCropRect({
          x: clamp(initial.x + dx, 0, 1 - initial.width),
          y: clamp(initial.y + dy, 0, 1 - initial.height),
          width: initial.width,
          height: initial.height
        });
      } else {
        this.resizeCropRect(this.cropGesture.operation, dx, dy, initial);
      }
    }

    endCropGesture(event) {
      if (!this.cropPointers.has(event.pointerId)) return;
      this.cropPointers.delete(event.pointerId);
      if (this.cropPointers.size === 1) {
        const [pointerId, point] = [...this.cropPointers.entries()][0];
        const crop = this.engine.state.crop;
        this.cropGesture = {
          pointerId,
          start: point,
          initial: { x: crop.x, y: crop.y, width: crop.width, height: crop.height },
          operation: "move"
        };
      } else if (this.cropPointers.size === 0) {
        this.cropGesture = null;
        if (this.activeTool === "crop") this.updateOutputFromCrop();
        this.commitHistory();
        this.renderSettings();
        this.scheduleRender();
      }
    }

    resizeCropRect(handle, dx, dy, initial) {
      let left = initial.x;
      let top = initial.y;
      let right = initial.x + initial.width;
      let bottom = initial.y + initial.height;
      if (handle.includes("w")) left = clamp(initial.x + dx, 0, right - .04);
      if (handle.includes("e")) right = clamp(initial.x + initial.width + dx, left + .04, 1);
      if (handle.includes("n")) top = clamp(initial.y + dy, 0, bottom - .04);
      if (handle.includes("s")) bottom = clamp(initial.y + initial.height + dy, top + .04, 1);
      let rect = { x: left, y: top, width: right - left, height: bottom - top };
      if (this.engine.state.crop.lock) {
        const ratio = this.engine.ratioValue() || (initial.width * this.engine.originalWidth) / (initial.height * this.engine.originalHeight);
        const heightDriven = handle === "n" || handle === "s";
        if (heightDriven) {
          rect.width = rect.height * ratio * this.engine.originalHeight / this.engine.originalWidth;
          if (rect.width > 1) {
            rect.width = 1;
            rect.height = rect.width * this.engine.originalWidth / (ratio * this.engine.originalHeight);
          }
          rect.x = clamp(initial.x + (initial.width - rect.width) / 2, 0, 1 - rect.width);
          rect.y = handle === "n" ? bottom - rect.height : top;
        } else {
          const normalizedHeight = rect.width * this.engine.originalWidth / (ratio * this.engine.originalHeight);
          if (handle.includes("n")) rect.y = bottom - normalizedHeight;
          rect.height = normalizedHeight;
          if (!handle.includes("n")) rect.y = top;
          if (rect.y < 0 || rect.y + rect.height > 1) {
            const maxHeight = handle.includes("n") ? bottom : 1 - top;
            rect.height = clamp(rect.height, .04, Math.min(1, maxHeight));
            rect.y = handle.includes("n") ? bottom - rect.height : top;
            rect.width = rect.height * ratio * this.engine.originalHeight / this.engine.originalWidth;
            if (handle.includes("w")) rect.x = clamp(right - rect.width, 0, 1 - rect.width);
          }
        }
      }
      rect.width = clamp(rect.width, .04, 1);
      rect.height = clamp(rect.height, .04, 1);
      rect.x = clamp(rect.x, 0, 1 - rect.width);
      rect.y = clamp(rect.y, 0, 1 - rect.height);
      this.setCropRect(rect);
    }

    scaleCropRect(scale, initial = this.engine.state.crop) {
      const ratio = this.engine.ratioValue() || (initial.width * this.engine.originalWidth) / (initial.height * this.engine.originalHeight);
      let width = clamp(initial.width * scale, .04, 1);
      let height = this.engine.state.crop.lock
        ? width * this.engine.originalWidth / (ratio * this.engine.originalHeight)
        : clamp(initial.height * scale, .04, 1);
      if (height > 1) {
        height = 1;
        if (this.engine.state.crop.lock) width = height * ratio * this.engine.originalHeight / this.engine.originalWidth;
      }
      const centerX = initial.x + initial.width / 2;
      const centerY = initial.y + initial.height / 2;
      this.setCropRect({
        x: clamp(centerX - width / 2, 0, 1 - width),
        y: clamp(centerY - height / 2, 0, 1 - height),
        width,
        height
      });
    }

    setCropRect(rect) {
      Object.assign(this.engine.state.crop, rect);
      this.syncInteractiveOverlays();
    }

    cropWithWheel(event) {
      if (!this.isCropModeActive()) return;
      event.preventDefault();
      const crop = this.engine.state.crop;
      const initial = { x: crop.x, y: crop.y, width: crop.width, height: crop.height };
      this.scaleCropRect(event.deltaY < 0 ? .93 : 1.075, initial);
      if (this.activeTool === "crop") this.updateOutputFromCrop();
      this.commitHistory();
      this.scheduleRender();
    }

    updateOutputFromCrop() {
      const crop = this.engine.state.crop;
      this.engine.state.output.width = Math.max(1, Math.round(crop.width * this.engine.originalWidth));
      this.engine.state.output.height = Math.max(1, Math.round(crop.height * this.engine.originalHeight));
    }

    startWatermarkGesture(event) {
      if (this.activeTool !== "watermark" || !this.engine.state.watermark.enabled) return;
      event.preventDefault();
      this.watermarkControl.setPointerCapture(event.pointerId);
      this.watermarkGesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        x: this.engine.state.watermark.x,
        y: this.engine.state.watermark.y
      };
    }

    moveWatermarkGesture(event) {
      if (!this.watermarkGesture || this.watermarkGesture.pointerId !== event.pointerId) return;
      event.preventDefault();
      const rect = this.canvasChecker.getBoundingClientRect();
      this.engine.state.watermark.x = clamp(this.watermarkGesture.x + (event.clientX - this.watermarkGesture.startX) / rect.width * 100, 0, 100);
      this.engine.state.watermark.y = clamp(this.watermarkGesture.y + (event.clientY - this.watermarkGesture.startY) / rect.height * 100, 0, 100);
      this.syncInteractiveOverlays();
      this.scheduleRender();
    }

    endWatermarkGesture(event) {
      if (!this.watermarkGesture || this.watermarkGesture.pointerId !== event.pointerId) return;
      this.watermarkGesture = null;
      this.commitHistory();
      this.renderSettings();
    }

    resizeWatermarkWithWheel(event) {
      if (this.activeTool !== "watermark" || !this.engine.state.watermark.enabled) return;
      event.preventDefault();
      this.engine.state.watermark.size = clamp(this.engine.state.watermark.size + (event.deltaY < 0 ? .5 : -.5), 1, 30);
      this.syncInteractiveOverlays();
      this.scheduleRender();
    }

    async openExportModal() {
      if (!this.engine.image) return;
      try {
        this.exportTopButton.disabled = true;
        this.downloadButton.disabled = true;
        this.setRenderStatus("Çıktı hazırlanıyor…", true);
        this.pendingExport = await this.engine.toBlob();
        const { canvas, blob, dimensions } = this.pendingExport;
        const scale = Math.min(440 / canvas.width, 200 / canvas.height, 1);
        this.exportPreviewCanvas.width = Math.max(1, Math.round(canvas.width * scale));
        this.exportPreviewCanvas.height = Math.max(1, Math.round(canvas.height * scale));
        this.exportPreviewCanvas.getContext("2d").drawImage(canvas, 0, 0, this.exportPreviewCanvas.width, this.exportPreviewCanvas.height);
        this.exportFilename.value = safeName(this.engine.file?.name || "pixelforge-output");
        this.modalDimensions.textContent = `${dimensions.width} × ${dimensions.height}`;
        this.modalFormat.textContent = labelForMime(this.engine.state.output.mime);
        this.modalSize.textContent = formatBytes(blob.size);
        const multiple = this.files.length > 1;
        this.downloadAllZipButton.disabled = !multiple;
        this.downloadSeparateButton.disabled = !multiple;
        this.mergePdfButton.disabled = !multiple;
        this.exportProgress.classList.add("hidden");
        this.exportModal.classList.remove("hidden");
        this.setRenderStatus("Hazır", false);
      } catch (error) {
        this.setRenderStatus("Hata", false);
        this.showToast("Çıktı oluşturulamadı", error.message, "error");
      } finally {
        this.exportTopButton.disabled = false;
        this.downloadButton.disabled = false;
      }
    }

    confirmExport() {
      if (!this.pendingExport) return;
      const extension = extForMime(this.engine.state.output.mime);
      const filename = `${safeName(this.exportFilename.value)}.${extension}`;
      downloadBlob(this.pendingExport.blob, filename);
      this.hideExportModal();
      this.showToast("İndirme başladı", `${filename} · ${formatBytes(this.pendingExport.blob.size)}`);
    }

    async downloadCurrentZip() {
      if (!this.pendingExport) return;
      try {
        const extension = extForMime(this.engine.state.output.mime);
        const filename = `${safeName(this.exportFilename.value)}.${extension}`;
        const zip = await createZip([{ name: filename, blob: this.pendingExport.blob }]);
        downloadBlob(zip, `pixelforge-${extension}-dosyasi.zip`);
        this.showToast("ZIP hazır", `${filename} arşive eklendi.`);
      } catch (error) {
        this.showToast("ZIP oluşturulamadı", error.message, "error");
      }
    }

    async createBatchOutputs() {
      this.exportCancelled = false;
      this.showExportProgress(0, "Toplu işlem başlatılıyor…");
      const outputs = [];
      const names = new Map();
      const sharedState = clone(this.engine.state);
      const keepOriginalAspect = this.batchKeepOriginalAspect ? this.batchKeepOriginalAspect.checked : true;
      for (let index = 0; index < this.files.length; index += 1) {
        if (this.exportCancelled) throw new Error("İşlem kullanıcı tarafından iptal edildi.");
        const item = this.files[index];
        this.showExportProgress(Math.round(index / this.files.length * 100), `${item.file.name} işleniyor…`);
        const temporary = new ImageEngine();
        try {
          await temporary.loadFile(item.file);
          const nextState = clone(sharedState);
          if (keepOriginalAspect) {
            nextState.output.width = temporary.originalWidth;
            nextState.output.height = temporary.originalHeight;
            nextState.crop = { ...nextState.crop, x: 0, y: 0, width: 1, height: 1, ratio: "free", lock: false };
          }
          temporary.state = nextState;
          temporary.watermarkImage = this.engine.watermarkImage;
          const result = await temporary.toBlob();
          const base = safeName(item.file.name);
          const count = names.get(base) || 0;
          names.set(base, count + 1);
          const suffix = count ? `-${count + 1}` : "";
          outputs.push({
            name: `${base}${suffix}.${extForMime(sharedState.output.mime)}`,
            blob: result.blob
          });
          item.status = "Tamamlandı";
          item.error = "";
        } catch (error) {
          item.status = "Hata";
          item.error = error.message;
          throw new Error(`${item.file.name}: ${error.message}`);
        } finally {
          temporary.dispose();
          this.updateFileTray();
        }
      }
      this.showExportProgress(100, `${outputs.length} çıktı hazır`);
      return outputs;
    }

    async downloadAllZip() {
      try {
        const outputs = await this.createBatchOutputs();
        if (this.exportCancelled) return;
        const zip = await createZip(outputs);
        const extension = extForMime(this.engine.state.output.mime);
        downloadBlob(zip, `pixelforge-${extension}-dosyalari.zip`);
        this.showToast("Toplu ZIP hazır", `${outputs.length} dosya arşivlendi.`);
      } catch (error) {
        this.showToast("Toplu ZIP oluşturulamadı", error.message, "error");
      } finally {
        setTimeout(() => this.exportProgress.classList.add("hidden"), 900);
      }
    }

    async downloadSeparate() {
      try {
        const outputs = await this.createBatchOutputs();
        if (this.exportCancelled) return;
        outputs.forEach((output, index) => setTimeout(() => downloadBlob(output.blob, output.name), index * 180));
        this.showToast("İndirmeler başladı", `${outputs.length} dosya ayrı ayrı gönderildi.`);
      } catch (error) {
        this.showToast("Toplu indirme başarısız", error.message, "error");
      } finally {
        setTimeout(() => this.exportProgress.classList.add("hidden"), 900);
      }
    }

    async mergeAllPdf() {
      this.exportCancelled = false;
      this.showExportProgress(0, "PDF sayfaları hazırlanıyor…");
      const canvases = [];
      const sharedState = clone(this.engine.state);
      try {
        for (let index = 0; index < this.files.length; index += 1) {
          if (this.exportCancelled) throw new Error("İşlem kullanıcı tarafından iptal edildi.");
          const item = this.files[index];
          this.showExportProgress(Math.round(index / this.files.length * 90), `${item.file.name} PDF sayfasına dönüştürülüyor…`);
          const temporary = new ImageEngine();
          try {
            await temporary.loadFile(item.file);
            temporary.state = clone(sharedState);
            temporary.state.output.mime = "application/pdf";
            temporary.watermarkImage = this.engine.watermarkImage;
            const canvas = document.createElement("canvas");
            temporary.render(canvas);
            canvases.push(canvas);
          } finally {
            temporary.dispose();
          }
        }
        const pdf = await buildPdfFromCanvases(canvases);
        this.showExportProgress(100, `${canvases.length} sayfalı PDF hazır`);
        downloadBlob(pdf, "pixelforge-birlestirilmis-gorseller.pdf");
        this.showToast("PDF hazır", `${canvases.length} görsel tek PDF dosyasında birleştirildi.`);
      } catch (error) {
        this.showToast("PDF oluşturulamadı", error.message, "error");
      } finally {
        setTimeout(() => this.exportProgress.classList.add("hidden"), 900);
      }
    }

    showExportProgress(value, label) {
      this.exportProgress.classList.remove("hidden");
      this.exportProgressBar.value = value;
      this.exportProgressValue.textContent = `${value}%`;
      this.exportProgressLabel.textContent = label;
    }

    hideExportModal() {
      this.exportModal.classList.add("hidden");
      this.pendingExport = null;
      this.exportCancelled = true;
    }

    async readClipboard() {
      if (!navigator.clipboard?.read) {
        this.showToast("Panodan yapıştır", "Görseli kopyalayıp Ctrl+V tuşlarına bas.");
        return;
      }
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const type = item.types.find(value => value.startsWith("image/"));
          if (!type) continue;
          const blob = await item.getType(type);
          await this.addFiles([new File([blob], `pasted-image.${type.split("/")[1]}`, { type })]);
          return;
        }
        this.showToast("Görsel bulunamadı", "Panoda desteklenen bir görsel yok.");
      } catch {
        this.showToast("Panoya erişilemedi", "Görseli kopyalayıp Ctrl+V tuşlarını kullan.");
      }
    }

    handlePaste(event) {
      const files = [...event.clipboardData?.items || []]
        .filter(item => item.type.startsWith("image/"))
        .map(item => item.getAsFile())
        .filter(Boolean);
      if (files.length) {
        event.preventDefault();
        this.addFiles(files);
      }
    }

    hasDraggedFiles(event) {
      const types = event.dataTransfer?.types;
      return Boolean(types && Array.from(types).includes("Files"));
    }

    handleDragEnter(event) {
      if (!this.hasDraggedFiles(event) || this.cropGesture) return;
      event.preventDefault();
      this.dragDepth += 1;
      this.dropOverlay.classList.add("visible");
    }

    handleDragLeave(event) {
      event.preventDefault();
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (!this.dragDepth) this.dropOverlay.classList.remove("visible");
    }

    handleDrop(event) {
      this.dragDepth = 0;
      this.dropOverlay.classList.remove("visible");
      if (!this.hasDraggedFiles(event) || this.cropGesture) return;
      event.preventDefault();
      const files = [...event.dataTransfer.files];
      if (files.length) this.addFiles(files);
    }

    pickPixel(event) {
      if (!this.engine.image || this.activeTool !== "palette") return;
      const rect = this.previewCanvas.getBoundingClientRect();
      const x = clamp(Math.floor((event.clientX - rect.left) * this.previewCanvas.width / rect.width), 0, this.previewCanvas.width - 1);
      const y = clamp(Math.floor((event.clientY - rect.top) * this.previewCanvas.height / rect.height), 0, this.previewCanvas.height - 1);
      const [red, green, blue, alpha] = this.previewCanvas.getContext("2d", { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
      const color = {
        red, green, blue,
        hex: `#${[red, green, blue].map(value => value.toString(16).padStart(2, "0")).join("").toUpperCase()}`
      };
      const info = document.getElementById("pickerInfo");
      if (info) {
        info.innerHTML = `<b style="color:${color.hex}">${color.hex}</b><br>RGB ${red}, ${green}, ${blue}<br>HSL ${rgbToHsl(color)} · Alfa ${Math.round(alpha / 255 * 100)}%<br><button class="secondary-action" style="margin-top:8px" data-copy-picked="${color.hex}">Rengi kopyala</button>`;
        info.querySelector("[data-copy-picked]").addEventListener("click", () => {
          this.copyText(color.hex);
          this.showToast("Renk kopyalandı", color.hex);
        });
      }
      const checker = this.canvasChecker.getBoundingClientRect();
      this.pixelPicker.style.display = "block";
      this.pixelPicker.style.left = `${event.clientX - checker.left}px`;
      this.pixelPicker.style.top = `${event.clientY - checker.top}px`;
      this.pixelPicker.style.background = color.hex;
    }

    async copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const area = document.createElement("textarea");
        area.value = text;
        document.body.append(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
    }

    handleKeyboard(event) {
      const editing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        event.shiftKey ? this.redo() : this.undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        this.redo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        this.openExportModal();
        return;
      }
      if (event.key === "Escape") {
        this.hideExportModal();
        this.settingsPanel.classList.remove("open");
        return;
      }
      if (!editing) {
        if (event.key === "0") {
          this.zoomMode = "fit";
          this.applyPreviewSize();
        } else if (event.key === "+" || event.key === "=") this.changeZoom(25);
        else if (event.key === "-") this.changeZoom(-25);
      }
    }

    showToast(title, detail, type = "success") {
      const toast = document.createElement("div");
      toast.className = "toast";
      toast.innerHTML = `<i>${type === "error" ? "!" : "✓"}</i><span><b></b><small></small></span>`;
      toast.querySelector("b").textContent = title;
      toast.querySelector("small").textContent = detail;
      this.toastRegion.append(toast);
      setTimeout(() => {
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) toast.remove();
        else toast.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(8px)" }], { duration: 220, fill: "forwards" }).finished.then(() => toast.remove());
      }, 3600);
    }
  }

  window.PixelForgeCore = { createZip, canvasToGif, buildPdfFromCanvases };
  window.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("previewCanvas")) return;
    const app = new StudioApp();
    app.init();
    window.PixelForgeStudio = app;
  });
})();
