// Netlify counterpart of the /api/reolink-image route in server.js.
async function resolveReolinkImage(slug) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(`https://reolink.com/product/${slug}/`, {
        headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "en-US,en" },
        signal: AbortSignal.timeout(8000),
      });
      const html = await r.text();
      const i = html.indexOf('"@type":"Product"');
      const m = i >= 0 && html.slice(i, i + 3000).match(/"image":\[?"([^"]+)"/);
      if (m) return m[1];
    } catch {
      /* retry */
    }
  }
  return null;
}

export default async (req) => {
  const slug = (new URL(req.url).searchParams.get("slug") || "").toLowerCase();
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return new Response("Bad slug", { status: 400 });
  const image = await resolveReolinkImage(slug);
  return Response.json(
    { image },
    {
      status: image ? 200 : 404,
      headers: image
        ? { "Cache-Control": "public, max-age=3600", "Netlify-CDN-Cache-Control": "public, durable, max-age=86400" }
        : { "Cache-Control": "no-store" },
    },
  );
};

export const config = { path: "/api/reolink-image", method: "GET" };
