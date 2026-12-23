import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, relative, resolve } from "node:path";

const root = resolve(process.cwd());
const port = Number(process.env.PIXELFORGE_PORT || 4173);
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json"
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", "http://localhost");
    const requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const absolute = normalize(join(root, requested));
    if (relative(root, absolute).startsWith("..")) {
      response.writeHead(403).end("Forbidden");
      return;
    }
    const info = await stat(absolute);
    const file = info.isDirectory() ? join(absolute, "index.html") : absolute;
    const body = await readFile(file);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(body);
  } catch {
    try {
      const body = await readFile(join(root, "404.html"));
      response.writeHead(404, { "Content-Type": "text/html; charset=utf-8" }).end(body);
    } catch {
      response.writeHead(404).end("Not found");
    }
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`PixelForge: http://127.0.0.1:${port}`);
});
