const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 5173;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const PDFJS = path.join(ROOT, "node_modules", "pdfjs-dist", "build");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".map": "application/json",
};

const imageCache = new Map();

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-cache" });
  res.end(body);
}

function serveFile(res, baseDir, relPath) {
  const filePath = path.normalize(path.join(baseDir, relPath));
  if (!filePath.startsWith(baseDir)) return send(res, 403, "Forbidden");
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, "Not found");
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

// Resolves a Reolink product image from the product page's JSON-LD (used when the catalog has no image URL).
async function resolveReolinkImage(slug) {
  if (imageCache.has(slug)) return imageCache.get(slug);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(`https://reolink.com/product/${slug}/`, {
        headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "en-US,en" },
      });
      const html = await r.text();
      const i = html.indexOf('"@type":"Product"');
      if (i >= 0) {
        const m = html.substr(i, 3000).match(/"image":\[?"([^"]+)"/);
        if (m) {
          imageCache.set(slug, m[1]);
          return m[1];
        }
      }
    } catch {
      /* retry */
    }
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = decodeURIComponent(url.pathname);

  if (p === "/api/reolink-image") {
    const slug = (url.searchParams.get("slug") || "").toLowerCase();
    if (!/^[a-z0-9-]{2,60}$/.test(slug)) return send(res, 400, "Bad slug");
    const img = await resolveReolinkImage(slug);
    return send(res, img ? 200 : 404, JSON.stringify({ image: img }), MIME[".json"]);
  }
  if (p.startsWith("/vendor/pdfjs/")) return serveFile(res, PDFJS, p.slice("/vendor/pdfjs/".length));
  serveFile(res, PUBLIC, p === "/" ? "index.html" : p);
});

server.listen(PORT, () => console.log(`CamDesigner running at http://localhost:${PORT}`));
