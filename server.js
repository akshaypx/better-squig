import { createServer } from "node:http";
import { URL } from "node:url";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

import {
  ensureStore,
  countCatalogItems,
  getAllCatalogItems,
  listCatalogItems,
  findCatalogItem,
  getStore,
  saveStore,
  upsertManyCatalogItems,
} from "./lib/store.js";
import { analyzeTuning, buildCatalogInsights } from "./lib/analysis.js";
import { ingestSquigLink, normalizeShopLinkRecord } from "./lib/squig.js";

const PORT = Number(process.env.PORT || 3001);
const PUBLIC_DIR = new URL("./public/", import.meta.url);

await ensureStore();

function json(res, status, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function text(res, status, body, contentType = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "content-type": contentType,
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function mimeType(pathname) {
  switch (extname(pathname)) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
      return "application/javascript; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".ico":
      return "image/x-icon";
    default:
      return "text/plain; charset=utf-8";
  }
}

async function serveStatic(pathname, res) {
  const safePath = pathname === "/" ? "index.html" : pathname.replace(/^\//, "");
  const fileUrl = new URL(safePath, PUBLIC_DIR);
  if (!fileUrl.href.startsWith(PUBLIC_DIR.href)) return false;
  try {
    const body = await readFile(fileUrl);
    res.writeHead(200, {
      "content-type": mimeType(fileUrl.pathname),
      "content-length": body.length,
      "cache-control": "no-store",
    });
    res.end(body);
    return true;
  } catch {
    return false;
  }
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return null;
  return JSON.parse(raw);
}

function sendNotFound(res) {
  json(res, 404, { error: "Not Found" });
}

function toQueryObject(url) {
  const query = Object.fromEntries(url.searchParams.entries());
  if (query.limit) query.limit = Number(query.limit);
  if (query.offset) query.offset = Number(query.offset);
  return query;
}

async function handleRequest(req, res) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const { pathname } = url;
  const method = req.method === "HEAD" ? "GET" : req.method;

  if (method === "GET" && pathname === "/health") {
    return json(res, 200, { ok: true, service: "better-squig-api", now: new Date().toISOString() });
  }

  if (method === "GET" && (pathname === "/" || pathname === "/index.html" || pathname === "/styles.css" || pathname === "/app.js")) {
    const served = await serveStatic(pathname, res);
    if (served) return;
  }

  if (method === "GET" && pathname === "/api/v1/catalog") {
    const query = toQueryObject(url);
    const items = listCatalogItems(query).map((item) => ({ ...item, analysis: analyzeTuning(item) }));
    const total = countCatalogItems(query);
    return json(res, 200, { items, total });
  }

  if (method === "GET" && pathname.startsWith("/api/v1/catalog/")) {
    const id = decodeURIComponent(pathname.replace("/api/v1/catalog/", ""));
    const item = findCatalogItem(id);
    if (!item) return sendNotFound(res);
    return json(res, 200, { ...item, analysis: analyzeTuning(item) });
  }

  if (method === "GET" && pathname === "/api/v1/search") {
    const query = (url.searchParams.get("q") || "").trim().toLowerCase();
    const items = listCatalogItems({ q: query, limit: 50 });
    return json(res, 200, { query, items, total: items.length });
  }

  if (method === "GET" && pathname === "/api/v1/stats") {
    const store = getStore();
    const insights = buildCatalogInsights(store.catalog.items);
    return json(res, 200, {
      catalogCount: store.catalog.items.length,
      databaseCount: store.squig.databases.length,
      modelCount: store.squig.models.length,
      measurementCount: store.squig.measurements.length,
      evaluationCount: store.squig.evaluations.length,
      importedAt: store.meta.updatedAt,
      tuningInsights: insights,
    });
  }

  if (method === "GET" && pathname === "/api/v1/insights") {
    const items = getAllCatalogItems();
    return json(res, 200, buildCatalogInsights(items));
  }

  if (method === "POST" && pathname === "/api/v1/ingest/shop-links") {
    const shopLinks = JSON.parse(await readFile(new URL("./data/shop_links.json", import.meta.url), "utf8"));
    const records = shopLinks.map(normalizeShopLinkRecord);
    const result = upsertManyCatalogItems(records, { source: "shop_links" });
    const store = getStore();
    saveStore(store);
    return json(res, 200, result);
  }

  if (method === "POST" && pathname === "/api/v1/ingest/squiglink") {
    const payload = await readBody(req);
    if (!payload || typeof payload !== "object") {
      return json(res, 400, { error: "Expected JSON body" });
    }
    const sourceUrl = typeof payload.sourceUrl === "string" ? payload.sourceUrl : "";
    if (!sourceUrl) {
      return json(res, 400, { error: "`sourceUrl` is required" });
    }
    const result = await ingestSquigLink({
      sourceUrl,
      databaseId: typeof payload.databaseId === "string" ? payload.databaseId : undefined,
      refresh: Boolean(payload.refresh),
    });
    return json(res, 200, result);
  }

  if (method === "GET" && pathname === "/api/v1/legacy/data/phone_book.json") {
    const databaseId = url.searchParams.get("database_id");
    if (!databaseId) return json(res, 400, { error: "`database_id` is required" });
    const store = getStore();
    const phoneBook = store.squig.phoneBooks[databaseId];
    if (!phoneBook) return sendNotFound(res);
    return json(res, 200, phoneBook);
  }

  if (method === "GET" && pathname.startsWith("/api/v1/legacy/data/")) {
    const fileName = decodeURIComponent(pathname.replace("/api/v1/legacy/data/", ""));
    const store = getStore();
    const raw = store.squig.rawFiles[fileName];
    if (!raw) return sendNotFound(res);
    return text(res, 200, raw, "text/plain; charset=utf-8");
  }

  if (method === "GET" && pathname === "/") {
    return text(
      res,
      200,
      [
        "better-squig",
        "",
        "Open /api/v1/stats for API stats.",
        "Use the frontend on this page to browse the catalog.",
      ].join("\n"),
    );
  }

  return sendNotFound(res);
}

createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    console.error(error);
    json(res, 500, { error: "Internal Server Error", message: error?.message || String(error) });
  });
}).listen(PORT, () => {
  console.log(`better-squig-api listening on http://localhost:${PORT}`);
});
