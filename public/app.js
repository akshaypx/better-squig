const state = {
  stats: null,
  items: [],
  filtered: [],
  selectedId: null,
  query: "",
  type: "",
  tuning: "",
  useCase: "",
};

const els = {
  apiStatus: document.getElementById("apiStatus"),
  stats: document.getElementById("stats"),
  heroHighlights: document.getElementById("heroHighlights"),
  themeToggle: document.getElementById("themeToggle"),
  searchInput: document.getElementById("searchInput"),
  typeFilters: document.getElementById("typeFilters"),
  activeFilters: document.getElementById("activeFilters"),
  clearFilters: document.getElementById("clearFilters"),
  catalogGrid: document.getElementById("catalogGrid"),
  catalogTitle: document.getElementById("catalogTitle"),
  catalogMeta: document.getElementById("catalogMeta"),
  inspector: document.getElementById("inspector"),
  ingestButton: document.getElementById("ingestButton"),
  squigUrlInput: document.getElementById("squigUrlInput"),
  seedShopLinks: document.getElementById("seedShopLinks"),
  useCaseGrid: document.getElementById("useCaseGrid"),
  tuningGrid: document.getElementById("tuningGrid"),
};

const THEME_KEY = "better-squig-theme";

function fmt(n) {
  return new Intl.NumberFormat().format(n);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function setStatus(text, tone = "info") {
  els.apiStatus.textContent = text;
  els.apiStatus.style.color =
    tone === "good" ? "var(--accent-3)" : tone === "bad" ? "#ff9b8a" : "var(--accent-3)";
}

function systemTheme() {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme(theme) {
  const nextTheme = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = nextTheme;
  if (els.themeToggle) {
    els.themeToggle.textContent = nextTheme === "dark" ? "Light mode" : "Dark mode";
    els.themeToggle.setAttribute(
      "aria-label",
      nextTheme === "dark" ? "Switch to light mode" : "Switch to dark mode",
    );
  }
}

function initializeTheme() {
  try {
    const savedTheme = window.localStorage.getItem(THEME_KEY);
    applyTheme(savedTheme || systemTheme());
  } catch {
    applyTheme(systemTheme());
  }
}

function toggleTheme() {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  try {
    window.localStorage.setItem(THEME_KEY, nextTheme);
  } catch {
    // Ignore storage errors and keep the in-memory theme.
  }
  applyTheme(nextTheme);
}

function activeAnalysisLabel(item) {
  return item?.analysis?.primary?.label || "Unknown / Inferred";
}

const USE_CASES = [
  {
    id: "gaming",
    label: "Gaming",
    hint: "Positional cues, energy, easy directionality",
    terms: ["gaming", "dialogue", "imaging", "movies"],
    tunings: ["V-Shaped", "Neutral / Studio", "Vocal-Forward"],
  },
  {
    id: "vocal",
    label: "Vocals",
    hint: "Voices, mids, podcasts, singer-first sets",
    terms: ["vocals", "vocal", "singers", "podcasts", "dialogue", "acoustic"],
    tunings: ["Vocal-Forward", "Warm Neutral"],
  },
  {
    id: "reference",
    label: "Reference",
    hint: "Mix checks, balance, cleaner presentation",
    terms: ["mix", "reference", "monitor", "studio", "all-rounder", "instrument separation"],
    tunings: ["Neutral / Studio"],
  },
  {
    id: "fun",
    label: "Fun",
    hint: "Bass, sparkle, excitement, modern genres",
    terms: ["edm", "hip-hop", "fun", "bass", "sparkle", "modern pop"],
    tunings: ["Basshead", "V-Shaped"],
  },
  {
    id: "long",
    label: "Long Sessions",
    hint: "Easy listening and low-fatigue signatures",
    terms: ["long sessions", "general listening", "relaxed", "non-fatiguing"],
    tunings: ["Warm Neutral"],
  },
  {
    id: "detail",
    label: "Detail",
    hint: "Air, separation, crisp leading edges",
    terms: ["detail", "microdetail", "airy", "sparkle", "technical", "resolution"],
    tunings: ["Bright / Treble", "Neutral / Studio"],
  },
];

function searchableText(item) {
  const analysis = item?.analysis || {};
  const primary = analysis.primary || {};
  const secondary = analysis.secondary || [];
  const pieces = [
    item?.id,
    item?.slug,
    item?.brand,
    item?.model,
    item?.displayName,
    item?.type,
    item?.source,
    item?.sourceUrl,
    item?.squiglinkUrl,
    item?.metadata?.description,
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

async function requestJson(path, options = {}) {
  const response = await fetch(path, {
    headers: {
      "content-type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error || response.statusText || "Request failed";
    throw new Error(message);
  }
  return data;
}

function currentItem() {
  return state.filtered.find((item) => item.id === state.selectedId) || state.filtered[0] || null;
}

function includesNormalized(values, needles) {
  const haystack = values
    .flat()
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  return needles.some((needle) => haystack.some((value) => value.includes(needle)));
}

function activeUseCaseConfig() {
  return USE_CASES.find((entry) => entry.id === state.useCase) || null;
}

function matchesUseCase(item, useCaseId) {
  if (!useCaseId) return true;
  const config = USE_CASES.find((entry) => entry.id === useCaseId);
  if (!config) return true;
  const analysis = item.analysis || {};
  const primary = analysis.primary || {};
  const values = [
    primary.label,
    primary.bestFor,
    primary.avoidIf,
    analysis.listenNotes,
    analysis.signature,
    item.metadata?.description,
  ];
  return (
    includesNormalized(values, config.terms) ||
    config.tunings.some((label) => label === primary.label)
  );
}

function matches(item) {
  const query = state.query.trim().toLowerCase();
  const type = state.type.trim().toLowerCase();
  const tuning = state.tuning.trim().toLowerCase();
  const useCase = state.useCase.trim().toLowerCase();
  const queryOk = !query || searchableText(item).includes(query);
  const typeOk = !type || String(item.type || "").toLowerCase() === type;
  const tuningOk = !tuning || activeAnalysisLabel(item).toLowerCase() === tuning;
  const useCaseOk = !useCase || matchesUseCase(item, useCase);
  return queryOk && typeOk && tuningOk && useCaseOk;
}

function enrichItem(item) {
  const shopLinks = item.shopLinks || {};
  const shopCount = Object.values(shopLinks).filter(Boolean).length;
  return {
    ...item,
    shopCount,
    hasEmbed: Boolean(item.embedCode),
    analysis: item.analysis || {
      primary: { label: "Unknown / Inferred", confidence: 20, bestFor: [], avoidIf: [] },
      secondary: [],
      signature: ["Needs more metadata"],
      listenNotes: "Tuning is inferred from the currently recorded catalog data.",
      source: "inferred-from-recorded-data",
      confidence: 20,
    },
  };
}

function renderStats() {
  const stats = state.stats || {};
  const cards = [
    ["Catalog", fmt(stats.catalogCount || state.items.length)],
    ["Databases", fmt(stats.databaseCount || 0)],
    ["Models", fmt(stats.modelCount || 0)],
    ["Measurements", fmt(stats.measurementCount || 0)],
    ["Evaluations", fmt(stats.evaluationCount || 0)],
  ];
  els.stats.innerHTML = cards
    .map(
      ([label, value]) => `
      <div class="fade-in">
        <div class="label">${escapeHtml(label)}</div>
        <div class="value">${escapeHtml(value)}</div>
      </div>`,
    )
    .join("");
}

function renderHeroHighlights() {
  const topCategory = state.stats?.tuningInsights?.topCategory || { label: "Unknown / Inferred", count: 0 };
  const highlights = [
    ["Top tuning", topCategory.label],
    ["Catalog ready", `${fmt(state.items.length)} sets`],
    ["Browse mode", state.useCase ? activeUseCaseConfig()?.label || "Use case" : state.tuning || "All tunings"],
  ];
  els.heroHighlights.innerHTML = highlights
    .map(
      ([label, value]) => `
        <div class="highlight-pill fade-in">
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(value)}</strong>
        </div>`,
    )
    .join("");
}

function tuningBuckets() {
  const insights = state.stats?.tuningInsights?.categories || [];
  const fallback = [
    "Basshead",
    "Warm Neutral",
    "Neutral / Studio",
    "Bright / Treble",
    "V-Shaped",
    "Vocal-Forward",
    "Unknown / Inferred",
  ].map((label) => ({ label, count: 0 }));
  const merged = [...insights];
  for (const entry of fallback) {
    if (!merged.some((item) => item.label === entry.label)) merged.push(entry);
  }
  return merged.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function renderDiscovery() {
  const useCaseCards = USE_CASES.map((entry) => {
    const count = state.items.filter((item) => matchesUseCase(item, entry.id)).length;
    const active = state.useCase === entry.id ? "active" : "";
    return `
      <button class="prompt-card ${active}" data-use-case="${escapeHtml(entry.id)}">
        <strong>${escapeHtml(entry.label)}</strong>
        <span>${escapeHtml(entry.hint)}</span>
        <em>${escapeHtml(`${fmt(count)} matches`)}</em>
      </button>`;
  });
  els.useCaseGrid.innerHTML = useCaseCards.join("");

  const buckets = tuningBuckets().slice(0, 8);
  els.tuningGrid.innerHTML = buckets
    .map(
      (bucket) => `
        <button class="tuning-card ${state.tuning === bucket.label ? "active" : ""}" data-category="${escapeHtml(
          bucket.label,
        )}">
          <span>${escapeHtml(bucket.label)}</span>
          <strong>${fmt(bucket.count || 0)}</strong>
        </button>`,
    )
    .join("");
}

function renderActiveFilters() {
  const bits = [];
  if (state.query) bits.push(`Search: "${state.query}"`);
  if (state.useCase) bits.push(`Use case: ${activeUseCaseConfig()?.label || state.useCase}`);
  if (state.tuning) bits.push(`Tuning: ${state.tuning}`);
  if (state.type) bits.push(`Type: ${state.type}`);
  const title = bits.length ? bits.join(" · ") : "Browsing the full catalog";
  els.activeFilters.innerHTML = `
    <div>
      <p class="eyebrow">Active filters</p>
      <h3>${escapeHtml(title)}</h3>
    </div>
    <button class="button button-ghost" id="clearFilters" type="button">Clear all</button>`;
  els.clearFilters = document.getElementById("clearFilters");
  els.clearFilters.addEventListener("click", clearFilters);
}

function clearFilters() {
  state.query = "";
  state.type = "";
  state.tuning = "";
  state.useCase = "";
  state.selectedId = null;
  els.searchInput.value = "";
  [...els.typeFilters.querySelectorAll(".chip")].forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.type === "");
  });
  renderCatalog();
}

function renderCatalog() {
  state.filtered = state.items.filter(matches).map(enrichItem);
  if (!state.filtered.some((item) => item.id === state.selectedId)) {
    state.selectedId = null;
  }
  if (!state.selectedId && state.filtered[0]) {
    state.selectedId = state.filtered[0].id;
  }
  const selected = currentItem();

  els.catalogTitle.textContent = state.filtered.length ? `${state.filtered.length} matches` : "No matches";
  const metaBits = [];
  if (state.query) metaBits.push(`Search: “${state.query}”`);
  if (state.useCase) metaBits.push(`Use case: ${activeUseCaseConfig()?.label || state.useCase}`);
  if (state.tuning) metaBits.push(`Tuning: ${state.tuning}`);
  if (state.type) metaBits.push(`Type: ${state.type}`);
  els.catalogMeta.textContent = metaBits.length ? metaBits.join(" · ") : "Browsing the full catalog";

  els.catalogGrid.innerHTML = state.filtered.length
    ? state.filtered
        .map((item) => {
          const active = item.id === state.selectedId ? "active" : "";
          const shopBadge = item.shopCount ? `${item.shopCount} shop links` : "No shop links";
          const tuningLabel = activeAnalysisLabel(item);
          const confidence = item.analysis?.confidence ?? 20;
          return `
            <button class="item-card ${active} fade-in" data-id="${escapeHtml(item.id)}">
              <div class="item-top">
                <span class="brand-pill">${escapeHtml(item.brand || "Unknown brand")}</span>
                <span class="meta-pill">${escapeHtml(item.type || "IEM")}</span>
                <span class="meta-pill">${escapeHtml(tuningLabel)}</span>
              </div>
              <div>
                <div class="model-name">${escapeHtml(item.displayName || item.model)}</div>
                <div class="microcopy">${escapeHtml(item.source || "catalog")} · ${escapeHtml(shopBadge)}</div>
              </div>
              <div class="item-bottom">
                <span class="item-link">${item.embedCode ? "Has Squig embed" : "Open details"}</span>
                <span class="item-link">${confidence}% inferred</span>
                <span class="item-link">View</span>
              </div>
            </button>`;
        })
        .join("")
    : `<div class="empty-state">No results. Try clearing the search or switching the filter.</div>`;

  renderInspector(selected);
  renderHeroHighlights();
  renderActiveFilters();
  renderDiscovery();
}

function safeLink(value) {
  if (!value) return "#";
  return String(value);
}

function addRipple(event) {
  const target = event.target.closest(
    "button, .link-button, .item-card, .prompt-card, .tuning-card, .chip",
  );
  if (!target || target.disabled) return;
  const rect = target.getBoundingClientRect();
  const ripple = document.createElement("span");
  const size = Math.max(rect.width, rect.height);
  const x = event.clientX - rect.left - size / 2;
  const y = event.clientY - rect.top - size / 2;
  ripple.className = "ripple";
  ripple.style.width = ripple.style.height = `${size}px`;
  ripple.style.left = `${x}px`;
  ripple.style.top = `${y}px`;
  target.appendChild(ripple);
  ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
}

function renderInspector(item) {
  if (!item) {
    els.inspector.innerHTML = `
      <div class="inspector-empty">
        <p class="eyebrow">Inspector</p>
        <h3>Select an IEM</h3>
        <p>Pick any card to see its beginner summary and inferred tuning analysis.</p>
      </div>`;
    return;
  }

  const shopLinks = Object.entries(item.shopLinks || {}).filter(([, url]) => url);
  const analysis = item.analysis || {};
  const primary = analysis.primary || {};
  const secondary = analysis.secondary || [];
  const signature = analysis.signature || [];
  const bestFor = primary.bestFor || [];
  const avoidIf = primary.avoidIf || [];
  els.inspector.innerHTML = `
    <div class="inspector-body fade-in">
      <div class="detail-top">
        <span class="brand-pill">${escapeHtml(item.brand || "Unknown brand")}</span>
        <span class="meta-pill">${escapeHtml(item.type || "IEM")}</span>
        <span class="meta-pill">${escapeHtml(item.source || "catalog")}</span>
      </div>

      <div class="detail-section">
        <p class="eyebrow">Selected</p>
        <h3>${escapeHtml(item.displayName || item.model)}</h3>
        <p class="detail-copy">
          ${escapeHtml(
            item.metadata?.description ||
              "This item is stored locally and ready for comparison, filtering, and later metadata enrichment.",
          )}
        </p>
      </div>

      <div class="analysis-panel">
        <div class="analysis-header">
          <div>
            <p class="eyebrow">Beginner summary</p>
            <h3>${escapeHtml(primary.label || "Unknown / Inferred")}</h3>
          </div>
          <span class="meta-pill">${escapeHtml(analysis.confidence || 20)}% confidence</span>
        </div>
        <p class="detail-copy">${escapeHtml(analysis.listenNotes || "Tuning inferred from recorded catalog data.")}</p>
        <div class="chip-stack">
          ${signature.map((chip) => `<span class="signal-chip">${escapeHtml(chip)}</span>`).join("")}
        </div>
        <div class="analysis-columns">
          <div>
            <h4>Best for</h4>
            <ul>${bestFor.map((item) => `<li>${escapeHtml(item)}</li>`).join("") || "<li>Needs more metadata</li>"}</ul>
          </div>
          <div>
            <h4>Avoid if</h4>
            <ul>${avoidIf.map((item) => `<li>${escapeHtml(item)}</li>`).join("") || "<li>Needs more metadata</li>"}</ul>
          </div>
        </div>
        ${secondary.length ? `<p class="microcopy">Also loosely resembles: ${secondary.map((x) => x.label).map(escapeHtml).join(", ")}</p>` : ""}
      </div>

      <div class="detail-section">
        <iframe
          class="detail-iframe"
          loading="lazy"
          src="${escapeHtml(item.squiglinkUrl || item.sourceUrl || "about:blank")}"
          title="${escapeHtml(item.displayName || item.model)} Squig view"
        ></iframe>
      </div>

      <div class="detail-section">
        <div class="detail-meta">
          <span class="meta-pill">${escapeHtml(item.shopCount || 0)} shop links</span>
          <span class="meta-pill">${escapeHtml(item.hasEmbed ? "Has embed" : "No embed")}</span>
          <span class="meta-pill">${escapeHtml(primary.label || "Unknown / Inferred")}</span>
        </div>
        <div class="link-row">
          <a class="link-button" href="${escapeHtml(item.squiglinkUrl || "#")}" target="_blank" rel="noreferrer">
            Open original Squig page
          </a>
          ${shopLinks
            .map(
              ([key, url]) => `
                <a class="link-button" href="${escapeHtml(url)}" target="_blank" rel="noreferrer">
                  Open ${escapeHtml(key)}
                </a>`,
            )
            .join("")}
        </div>
      </div>
    </div>`;
}

async function loadData() {
  setStatus("Loading catalog...");
  const [stats, catalog] = await Promise.all([
    requestJson("/api/v1/stats"),
    requestJson("/api/v1/catalog?limit=1000"),
  ]);
  state.stats = stats;
  state.items = catalog.items || [];
  setStatus("Live API ready", "good");
  renderStats();
  renderDiscovery();
  renderCatalog();
}

async function handleSearch() {
  state.query = els.searchInput.value;
  renderCatalog();
}

async function handleIngest() {
  const sourceUrl = els.squigUrlInput.value.trim();
  if (!sourceUrl) {
    setStatus("Paste a Squig URL first", "bad");
    return;
  }
  els.ingestButton.disabled = true;
  els.ingestButton.textContent = "Ingesting...";
  try {
    const result = await requestJson("/api/v1/ingest/squiglink", {
      method: "POST",
      body: JSON.stringify({ sourceUrl }),
    });
    setStatus(`Imported ${result.importResult.total} catalog items`, "good");
    await loadData();
  } catch (error) {
    setStatus(error.message, "bad");
  } finally {
    els.ingestButton.disabled = false;
    els.ingestButton.textContent = "Ingest";
  }
}

async function handleReloadShopLinks() {
  els.seedShopLinks.disabled = true;
  els.seedShopLinks.textContent = "Reloading...";
  try {
    await requestJson("/api/v1/ingest/shop-links", { method: "POST" });
    setStatus("Shop links reloaded", "good");
    await loadData();
  } catch (error) {
    setStatus(error.message, "bad");
  } finally {
    els.seedShopLinks.disabled = false;
    els.seedShopLinks.textContent = "Reload shop links";
  }
}

els.searchInput.addEventListener("input", handleSearch);
els.catalogGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-id]");
  if (!button) return;
  state.selectedId = button.dataset.id;
  renderCatalog();
});
els.ingestButton.addEventListener("click", handleIngest);
  els.seedShopLinks.addEventListener("click", handleReloadShopLinks);
  els.typeFilters.addEventListener("click", (event) => {
  const button = event.target.closest("[data-type]");
  if (!button) return;
  state.type = button.dataset.type || "";
  [...els.typeFilters.querySelectorAll(".chip")].forEach((chip) => chip.classList.remove("active"));
  button.classList.add("active");
  renderCatalog();
});
els.useCaseGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-use-case]");
  if (!button) return;
  const nextUseCase = button.dataset.useCase || "";
  state.useCase = state.useCase === nextUseCase ? "" : nextUseCase;
  state.tuning = "";
  state.selectedId = null;
  renderCatalog();
});
els.tuningGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-category]");
  if (!button) return;
  const nextTuning = button.dataset.category || "";
  state.tuning = state.tuning === nextTuning ? "" : nextTuning;
  state.useCase = "";
  state.selectedId = null;
  renderCatalog();
});
els.themeToggle.addEventListener("click", toggleTheme);
document.addEventListener("pointerdown", addRipple);

initializeTheme();
loadData().catch((error) => {
  console.error(error);
  setStatus(error.message, "bad");
  els.catalogGrid.innerHTML = `<div class="empty-state">Failed to load the API. Check the server and try again.</div>`;
});
