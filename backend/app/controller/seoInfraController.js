import { buildSitemapEntries, toSitemapIndexXml, toUrlXml } from "../services/seo/sitemapService.js";
import { getSeoRenderStats } from "../middleware/seoRenderMiddleware.js";

let lastSitemapBuildAt = null;
let lastSitemapCounts = {};
const sitemapCache = new Map();
const SITEMAP_CACHE_TTL_MS = parseInt(process.env.SITEMAP_CACHE_TTL_MS || "300000", 10);

async function getAllMaps(req) {
  const origin = getOrigin(req);
  const cached = sitemapCache.get(origin);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.maps;
  }
  const maps = await buildSitemapEntries(origin);
  lastSitemapBuildAt = new Date().toISOString();
  lastSitemapCounts = maps.counts;
  sitemapCache.set(origin, { maps, expiresAt: Date.now() + SITEMAP_CACHE_TTL_MS });
  return maps;
}

function getOrigin(req) {
  return `${req.protocol}://${req.get("host") || ""}`;
}

export async function getRobotsTxt(req, res) {
  const origin = getOrigin(req);
  const lines = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /admin",
    "Disallow: /seller",
    "Disallow: /delivery",
    "Disallow: /api/private",
    "Disallow: /login",
    "Disallow: /signup",
    "Disallow: /cart",
    "Disallow: /checkout",
    "Disallow: /orders",
    "Disallow: /profile",
    "Disallow: /wallet",
    "Disallow: /pay/",
    "Disallow: /track/",
    "",
    "User-agent: OAI-SearchBot",
    "Allow: /",
    "",
    "User-agent: PerplexityBot",
    "Allow: /",
    "",
    "User-agent: ClaudeBot",
    "Allow: /",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
  ];
  res.type("text/plain").send(lines.join("\n"));
}

export async function getSitemapIndex(req, res) {
  const origin = getOrigin(req);
  const maps = await getAllMaps(req);
  const nowIso = new Date().toISOString();
  const indexEntries = [];
  for (const key of ["pages", "products", "stores", "categories", "discoverCity", "discoverPincode"]) {
    const chunks = maps[key] || [];
    for (let i = 0; i < chunks.length; i += 1) {
      const name = key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      indexEntries.push({
        loc: `${origin}/sitemaps/${name}-${i + 1}.xml`,
        lastmod: nowIso,
      });
    }
  }
  res.setHeader("Cache-Control", "public, max-age=300");
  res.type("application/xml").send(toSitemapIndexXml(indexEntries));
}

export async function getSitemapChunk(req, res) {
  const { mapType, page } = req.params;
  if (!/^\d+$/.test(String(page || ""))) {
    return res.status(404).type("text/plain").send("Invalid sitemap page");
  }
  const maps = await getAllMaps(req);
  const normalized = {
    pages: "pages",
    products: "products",
    stores: "stores",
    categories: "categories",
    "discover-city": "discoverCity",
    "discover-pincode": "discoverPincode",
  }[mapType];
  if (!normalized) return res.status(404).type("text/plain").send("Unknown sitemap type");

  const index = parseInt(page, 10) - 1;
  const chunks = maps[normalized] || [];
  if (index < 0 || index >= chunks.length) {
    return res.status(404).type("text/plain").send("Sitemap page not found");
  }
  res.setHeader("Cache-Control", "public, max-age=300");
  res.type("application/xml").send(toUrlXml(chunks[index]));
}

export async function getSeoHealth(req, res) {
  return res.status(200).json({
    success: true,
    error: false,
    result: {
      renderer: {
        mode: process.env.SEO_RENDER_MODE || "inline",
        cacheTtlMs: parseInt(process.env.SEO_RENDER_CACHE_TTL_MS || "120000", 10),
        stats: getSeoRenderStats(),
      },
      sitemap: {
        lastBuildAt: lastSitemapBuildAt,
        counts: lastSitemapCounts,
      },
      now: new Date().toISOString(),
    },
  });
}
