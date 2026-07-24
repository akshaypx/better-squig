import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeTuning } from "./analysis.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const STORE_PATH = resolve(ROOT, "data", "local-store.json");

let cache = null;

function emptyStore() {
  return {
    meta: {
      version: 1,
      updatedAt: new Date().toISOString(),
    },
    catalog: {
      items: [],
    },
    squig: {
      databases: [],
      brands: [],
      models: [],
      measurements: [],
      evaluations: [],
      phoneBooks: {},
      rawFiles: {},
    },
  };
}

export async function ensureStore() {
  await mkdir(dirname(STORE_PATH), { recursive: true });
  try {
    await readFile(STORE_PATH, "utf8");
  } catch {
    await writeFile(STORE_PATH, JSON.stringify(emptyStore(), null, 2));
  }
  await loadStore();
}

export async function loadStore() {
  const raw = await readFile(STORE_PATH, "utf8");
  cache = JSON.parse(raw);
  cache.meta ??= { version: 1, updatedAt: new Date().toISOString() };
  cache.catalog ??= { items: [] };
  cache.squig ??= {
    databases: [],
    brands: [],
    models: [],
    measurements: [],
    evaluations: [],
    phoneBooks: {},
    rawFiles: {},
  };
  cache.catalog.items ??= [];
  cache.squig.databases ??= [];
  cache.squig.brands ??= [];
  cache.squig.models ??= [];
  cache.squig.measurements ??= [];
  cache.squig.evaluations ??= [];
  cache.squig.phoneBooks ??= {};
  cache.squig.rawFiles ??= {};
  return cache;
}

export function getStore() {
  if (!cache) {
    throw new Error("Store has not been loaded yet");
  }
  return cache;
}

export function saveStore(store = cache) {
  if (!store) throw new Error("No store available to save");
  store.meta.updatedAt = new Date().toISOString();
  cache = store;
  return writeFile(STORE_PATH, JSON.stringify(store, null, 2));
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function searchableText(item) {
  const analysis = analyzeTuning(item);
  const primary = analysis.primary || {};
  const secondary = analysis.secondary || [];
  const pieces = [
    item.id,
    item.slug,
    item.brand,
    item.model,
    item.displayName,
    item.type,
    item.source,
    item.sourceUrl,
    item.squiglinkUrl,
    item.metadata?.description,
    primary.label,
    primary.bestFor,
    primary.avoidIf,
    analysis.listenNotes,
    ...(analysis.signature || []),
    ...secondary.map((entry) => entry.label),
    ...secondary.flatMap((entry) => [entry.bestFor, entry.avoidIf]),
  ];
  return pieces
    .flat()
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function matchesQuery(item, q) {
  if (!q) return true;
  return searchableText(item).includes(q);
}

export function listCatalogItems({ q = "", type, brand, limit = 100, offset = 0 } = {}) {
  const store = getStore();
  const normalizedQuery = String(q || "").trim().toLowerCase();
  const normalizedType = type ? String(type).trim().toLowerCase() : "";
  const normalizedBrand = brand ? String(brand).trim().toLowerCase() : "";
  return store.catalog.items
    .filter((item) => matchesQuery(item, normalizedQuery))
    .filter((item) => (normalizedType ? String(item.type || "").toLowerCase() === normalizedType : true))
    .filter((item) => (normalizedBrand ? String(item.brand || "").toLowerCase() === normalizedBrand : true))
    .slice(offset, offset + limit);
}

export function getAllCatalogItems() {
  return getStore().catalog.items;
}

export function countCatalogItems({ q = "", type, brand } = {}) {
  const store = getStore();
  const normalizedQuery = String(q || "").trim().toLowerCase();
  const normalizedType = type ? String(type).trim().toLowerCase() : "";
  const normalizedBrand = brand ? String(brand).trim().toLowerCase() : "";
  return store.catalog.items
    .filter((item) => matchesQuery(item, normalizedQuery))
    .filter((item) => (normalizedType ? String(item.type || "").toLowerCase() === normalizedType : true))
    .filter((item) => (normalizedBrand ? String(item.brand || "").toLowerCase() === normalizedBrand : true)).length;
}

export function findCatalogItem(id) {
  const store = getStore();
  return store.catalog.items.find((item) => item.id === id || item.slug === id);
}

export function upsertManyCatalogItems(records, { source = "unknown" } = {}) {
  const store = getStore();
  let created = 0;
  let updated = 0;

  for (const record of records) {
    const existingIndex = store.catalog.items.findIndex((item) => item.id === record.id);
    const next = {
      ...record,
      source,
      importedAt: new Date().toISOString(),
    };
    if (existingIndex === -1) {
      store.catalog.items.push(next);
      created += 1;
    } else {
      store.catalog.items[existingIndex] = {
        ...store.catalog.items[existingIndex],
        ...next,
      };
      updated += 1;
    }
  }

  return {
    ok: true,
    created,
    updated,
    total: store.catalog.items.length,
  };
}

export function normalizeStoreRecord(input) {
  const displayName = input.displayName || input.model || input.name || "unknown";
  const id = input.id || slugify(displayName);
  return {
    id,
    slug: id,
    brand: input.brand || "",
    model: input.model || displayName,
    displayName,
    type: input.type || "IEM",
    squiglinkUrl: input.squiglinkUrl || input.squiglink_url || "",
    embedCode: input.embedCode || input.embed_code || "",
    shopLinks: input.shopLinks || input.shop_links || {},
    sourceUrl: input.sourceUrl || "",
    source: input.source || "manual",
    metadata: input.metadata || {},
  };
}

export { slugify };
