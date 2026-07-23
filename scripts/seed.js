import { readFile } from "node:fs/promises";

import { ensureStore, getStore, saveStore, upsertManyCatalogItems } from "../lib/store.js";
import { normalizeShopLinkRecord } from "../lib/squig.js";

await ensureStore();

const shopLinks = JSON.parse(await readFile(new URL("../data/shop_links.json", import.meta.url), "utf8"));
const records = shopLinks.map(normalizeShopLinkRecord);
const result = upsertManyCatalogItems(records, { source: "shop_links" });
await saveStore(getStore());

console.log(JSON.stringify({ ok: true, ...result }, null, 2));
