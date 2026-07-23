import { readFile } from "node:fs/promises";
import { URL } from "node:url";

import { getStore, normalizeStoreRecord, saveStore, upsertManyCatalogItems, slugify } from "./store.js";

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function getTextBetween(str, start, end) {
  const startIndex = str.indexOf(start);
  if (startIndex === -1) return "";
  const endIndex = str.indexOf(end, startIndex + start.length);
  if (endIndex === -1) return "";
  return str.slice(startIndex + start.length, endIndex);
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractJsonCandidates(html) {
  const candidates = [];
  const patterns = [
    /<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/gi,
    /<script[^>]+type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi,
    /window\.__INITIAL_STATE__\s*=\s*({[\s\S]*?});/gi,
    /self\.__next_f\.push\((\[[\s\S]*?\])\);/gi,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(html))) {
      candidates.push(match[1]);
    }
  }
  return candidates;
}

function deepCollectStrings(value, collector) {
  if (typeof value === "string") {
    collector.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) deepCollectStrings(item, collector);
    return;
  }
  if (value && typeof value === "object") {
    for (const entry of Object.values(value)) deepCollectStrings(entry, collector);
  }
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "better-squig-api/0.1",
      accept: "text/html,application/json;q=0.9,*/*;q=0.8",
    },
  });
  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status} for ${url}`);
  }
  return response.text();
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "better-squig-api/0.1",
      accept: "application/json,text/plain;q=0.9,*/*;q=0.8",
    },
  });
  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status} for ${url}`);
  }
  return response.json();
}

export function normalizeShopLinkRecord(row) {
  const displayName = row.model;
  const brandGuess = guessBrand(displayName);
  const modelGuess = displayName.slice(brandGuess.length).trim().replace(/^[\s-]+/, "") || displayName;
  return normalizeStoreRecord({
    id: slugify(displayName),
    brand: brandGuess,
    model: modelGuess,
    displayName,
    type: row.type || "IEM",
    squiglinkUrl: row.squiglink_url,
    embedCode: row.embed_code,
    shopLinks: {
      hfg_com: row.hfg_com || "",
      hfg_amzus: row.hfg_amzus || "",
      hfg_amzjp: row.hfg_amzjp || "",
      hfg_ali: row.hfg_ali || "",
    },
    source: "shop_links",
    metadata: {
      measurementDatabase: null,
    },
  });
}

function guessBrand(displayName) {
  const tokens = String(displayName || "").split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return displayName;
  const brandTokens = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    brandTokens.push(token);
    const next = tokens[i + 1] || "";
    if (/\d/.test(next) || /^[A-Z0-9]/.test(next) && !/^(Audio|Acoustics|Ears|HiFi|Hifi|Melody|B|X|TWS)$/i.test(next)) {
      break;
    }
    if (i >= 1) break;
  }
  return brandTokens.join(" ");
}

function extractEndpointCandidates(html, baseUrl) {
  const candidates = [];
  const patterns = [
    /\/legacy\/data\/phone_book\.json\?database_id=[^"'&<>\s)]+/g,
    /\/legacy\/data\/[^"'?<>\s)]+(?:L|R)\.txt/g,
    /\/legacy\/data\/[^"'?<>\s)]+\.txt/g,
    /\/databases\?[^"'<>\s)]+/g,
    /\/models\?[^"'<>\s)]+/g,
    /\/measurements\/[^"'<>\s)]+/g,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(html))) {
      candidates.push(new URL(match[0], baseUrl).toString());
    }
  }
  return unique(candidates);
}

function extractMetadataFromHtml(html, pageUrl) {
  const title = getTextBetween(html, "<title>", "</title>").trim();
  const canonicalMatch = html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i);
  const descriptionMatch = html.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/i);
  return {
    title,
    canonicalUrl: canonicalMatch ? canonicalMatch[1] : pageUrl,
    description: descriptionMatch ? descriptionMatch[1] : "",
  };
}

function normalizeDatabaseRecord(row) {
  return {
    id: row.id,
    kind: row.kind,
    path: row.path,
    user_id: row.user_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function normalizeModelRecord(row) {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand ? {
      id: row.brand.id,
      name: row.brand.name,
      created_at: row.brand.created_at,
      updated_at: row.brand.updated_at,
    } : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function normalizeMeasurementRecord(row) {
  return {
    id: row.id,
    database_id: row.database_id,
    model_id: row.model_id,
    label: row.label,
    kind: row.kind,
    created_at: row.created_at,
    updated_at: row.updated_at,
    left_channel: row.left_channel,
    right_channel: row.right_channel,
  };
}

async function tryFetchLegacyPhoneBook(baseUrl, databaseId) {
  const url = new URL("/legacy/data/phone_book.json", baseUrl);
  url.searchParams.set("database_id", databaseId);
  return fetchJson(url);
}

async function tryFetchMeasurement(baseUrl, measurementId) {
  const url = new URL(`/measurements/${measurementId}`, baseUrl);
  return fetchJson(url);
}

async function tryFetchMeasurementFile(baseUrl, measurementId, suffix) {
  const url = new URL(`/legacy/data/${measurementId} ${suffix}.txt`, baseUrl);
  return fetchText(url);
}

async function tryFetchEndpointManifest(baseUrl) {
  const html = await fetchText(baseUrl);
  const metadata = extractMetadataFromHtml(html, baseUrl);
  const jsonCandidates = extractJsonCandidates(html);
  const endpointCandidates = extractEndpointCandidates(html, baseUrl);
  const discoveredStrings = [];

  for (const candidate of jsonCandidates) {
    const parsed = safeJsonParse(candidate);
    if (parsed) deepCollectStrings(parsed, discoveredStrings);
  }

  return {
    metadata,
    endpointCandidates,
    discoveredStrings: unique(discoveredStrings),
  };
}

function discoverDatabaseId(payload, fallback = "") {
  if (typeof payload === "string" && payload.includes("database_id=")) {
    const match = payload.match(/database_id=([^"'&\s)]+)/);
    if (match) return match[1];
  }
  if (payload && typeof payload === "object") {
    for (const value of Object.values(payload)) {
      const found = discoverDatabaseId(value, fallback);
      if (found) return found;
    }
  }
  return fallback;
}

export async function ingestSquigLink({ sourceUrl, databaseId, refresh = false }) {
  const url = new URL(sourceUrl);
  const store = getStore();
  const pageUrl = refresh ? `${url.toString()}${url.search ? "&" : "?"}cachebust` : url.toString();

  const pageText = await fetchText(pageUrl);
  const manifest = await tryFetchEndpointManifest(pageUrl);
  const discoveredDatabaseId =
    databaseId ||
    discoverDatabaseId(manifest.discoveredStrings.join(" ")) ||
    discoverDatabaseId(pageText) ||
    "";

  const rawFiles = {};
  const phoneBooks = {};
  const databases = [];
  const models = [];
  const measurements = [];
  const evaluations = [];

  if (discoveredDatabaseId) {
    try {
      const phoneBook = await tryFetchLegacyPhoneBook(url.origin, discoveredDatabaseId);
      phoneBooks[discoveredDatabaseId] = phoneBook;
      if (Array.isArray(phoneBook)) {
        for (const brand of phoneBook) {
          if (!brand || !brand.name || !Array.isArray(brand.phones)) continue;
          const brandId = slugify(brand.name);
          for (const phone of brand.phones) {
            const modelId = slugify(`${brand.name} ${phone.name}`);
            models.push(
              normalizeModelRecord({
                id: modelId,
                name: phone.name,
                brand: {
                  id: brandId,
                  name: brand.name,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                },
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
            );
            if (phone.reviewLink || phone.reviewScore || phone.shopLink) {
              evaluations.push({
                model_id: modelId,
                review_score: phone.reviewScore || null,
                review_url: phone.reviewLink || null,
                shop_url: phone.shopLink || null,
              });
            }

            const fileIds = Array.isArray(phone.file) ? phone.file : [];
            const suffixes = Array.isArray(phone.suffix) ? phone.suffix : [];
            for (let index = 0; index < fileIds.length; index += 1) {
              const fileId = fileIds[index];
              const suffix = suffixes[index] || suffixes[0] || "L";
              if (!fileId) continue;
              try {
                const measurement = await tryFetchMeasurement(url.origin, fileId);
                measurements.push(normalizeMeasurementRecord(measurement));
                const rawText = await tryFetchMeasurementFile(url.origin, fileId, suffix);
                rawFiles[`${fileId} ${suffix}.txt`] = rawText;
              } catch (error) {
                rawFiles[`${fileId} ${suffix}.error.txt`] = String(error?.message || error);
              }
            }
          }
        }
      }

      databases.push(
        normalizeDatabaseRecord({
          id: discoveredDatabaseId,
          kind: "iems",
          path: url.pathname || "/",
          user_id: "",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      );
    } catch (error) {
      rawFiles[`phone_book_${discoveredDatabaseId}.error.txt`] = String(error?.message || error);
    }
  }

  const resultRecord = normalizeStoreRecord({
    id: slugify(sourceUrl),
    brand: manifest.metadata.title || url.host,
    model: manifest.metadata.title || url.pathname || sourceUrl,
    displayName: manifest.metadata.title || sourceUrl,
    type: "IEM",
    squiglinkUrl: sourceUrl,
    embedCode: "",
    shopLinks: {},
    sourceUrl,
    source: "squiglink",
    metadata: {
      ...manifest.metadata,
      discoveredDatabaseId,
      endpointCandidates: manifest.endpointCandidates,
    },
  });

  const importResult = upsertManyCatalogItems([resultRecord], { source: "squiglink" });
  store.squig.databases = uniqueById([...store.squig.databases, ...databases]);
  store.squig.models = uniqueById([...store.squig.models, ...models]);
  store.squig.measurements = uniqueById([...store.squig.measurements, ...measurements]);
  store.squig.evaluations = uniqueById([...store.squig.evaluations, ...evaluations]);
  store.squig.phoneBooks = {
    ...store.squig.phoneBooks,
    ...phoneBooks,
  };
  store.squig.rawFiles = {
    ...store.squig.rawFiles,
    ...rawFiles,
  };
  await saveStore(store);

  return {
    ok: true,
    sourceUrl,
    discoveredDatabaseId,
    importResult,
    found: {
      databases: databases.length,
      models: models.length,
      measurements: measurements.length,
      evaluations: evaluations.length,
      rawFiles: Object.keys(rawFiles).length,
    },
  };
}

function uniqueById(items) {
  const map = new Map();
  for (const item of items) {
    if (!item || !item.id) continue;
    map.set(item.id, item);
  }
  return [...map.values()];
}

export {
  fetchJson,
  fetchText,
  extractMetadataFromHtml,
  extractJsonCandidates,
  extractEndpointCandidates,
  discoverDatabaseId,
};
