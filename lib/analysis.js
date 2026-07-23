const CATEGORY_RULES = [
  {
    id: "basshead",
    label: "Basshead",
    tags: ["bass", "subbass", "sub bass", "slam", "punch", "fun", "thump", "hype"],
    bestFor: ["EDM", "hip-hop", "movies", "gaming"],
    avoidIf: ["You want a lean or analytical tuning."],
  },
  {
    id: "warm-neutral",
    label: "Warm Neutral",
    tags: ["warm", "smooth", "cozy", "lush", "relaxed", "neutral warm", "warm neutral"],
    bestFor: ["pop", "vocals", "long sessions", "general listening"],
    avoidIf: ["You want extra treble sparkle or hard-hitting sub-bass."],
  },
  {
    id: "neutral-studio",
    label: "Neutral / Studio",
    tags: ["neutral", "reference", "monitor", "studio", "flat", "pro"],
    bestFor: ["mix checks", "instrument separation", "all-rounder use"],
    avoidIf: ["You want a colored or exciting tuning."],
  },
  {
    id: "bright-treble",
    label: "Bright / Treble",
    tags: ["bright", "air", "airy", "sparkle", "treble", "crisp"],
    bestFor: ["detail lovers", "acoustic", "classical", "microdetail"],
    avoidIf: ["You are sensitive to treble or fatigue."],
  },
  {
    id: "v-shaped",
    label: "V-Shaped",
    tags: ["v-shaped", "v shape", "v-shape", "energetic", "exciting", "fun"],
    bestFor: ["gaming", "modern pop", "bass + sparkle"],
    avoidIf: ["You prefer mid-forward vocals or a natural midrange."],
  },
  {
    id: "vocal-forward",
    label: "Vocal-Forward",
    tags: ["vocal", "mid", "mid-forward", "female vocal", "male vocal"],
    bestFor: ["singers", "acoustic", "podcasts", "dialogue"],
    avoidIf: ["You want deep bass impact or huge treble energy."],
  },
];

const EXTRA_KEYWORDS = [
  ["harman", "Harman-ish"],
  ["balanced", "Balanced"],
  ["technical", "Technical"],
  ["imaging", "Imaging-first"],
  ["detail", "Detail-focused"],
  ["fun", "Fun tuning"],
];

const BRAND_DEFAULTS = [
  { needle: "64 audio", label: "Neutral / Studio", confidence: 45 },
  { needle: "moondrop", label: "Neutral / Studio", confidence: 40 },
  { needle: "truthear", label: "Neutral / Studio", confidence: 40 },
  { needle: "aful", label: "Warm Neutral", confidence: 42 },
  { needle: "kiwi ears", label: "Warm Neutral", confidence: 40 },
  { needle: "thieaudio", label: "V-Shaped", confidence: 38 },
  { needle: "simgot", label: "Bright / Treble", confidence: 42 },
  { needle: "letshuoer", label: "Neutral / Studio", confidence: 38 },
  { needle: "tanchjim", label: "Warm Neutral", confidence: 38 },
  { needle: "dunu", label: "Warm Neutral", confidence: 38 },
  { needle: "softears", label: "Neutral / Studio", confidence: 40 },
  { needle: "crinear", label: "Neutral / Studio", confidence: 42 },
  { needle: "hidizs", label: "V-Shaped", confidence: 36 },
  { needle: "nicehck", label: "Bright / Treble", confidence: 34 },
  { needle: "audiosense", label: "Neutral / Studio", confidence: 36 },
  { needle: "epz", label: "Bright / Treble", confidence: 34 },
  { needle: "subtonic", label: "Neutral / Studio", confidence: 44 },
  { needle: "nightjar", label: "Warm Neutral", confidence: 34 },
  { needle: "unique melody", label: "Neutral / Studio", confidence: 40 },
  { needle: "binary acoustics", label: "Neutral / Studio", confidence: 34 },
  { needle: "opusx", label: "Basshead", confidence: 30 },
  { needle: "canpur", label: "Neutral / Studio", confidence: 34 },
  { needle: "vzonis", label: "Neutral / Studio", confidence: 30 },
  { needle: "prisma audio", label: "Warm Neutral", confidence: 30 },
  { needle: "letshuoer", label: "Neutral / Studio", confidence: 38 },
];

function scoreText(item) {
  return [
    item.brand,
    item.model,
    item.displayName,
    item.type,
    item.source,
    item.metadata?.description,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function confidenceFromHits(hits) {
  if (hits <= 0) return 20;
  if (hits === 1) return 45;
  if (hits === 2) return 65;
  return 82;
}

export function analyzeTuning(item) {
  const text = scoreText(item);
  const matchedCategories = [];

  for (const rule of CATEGORY_RULES) {
    const hits = rule.tags.reduce((count, tag) => count + (text.includes(tag) ? 1 : 0), 0);
    if (hits > 0) {
      matchedCategories.push({
        id: rule.id,
        label: rule.label,
        score: hits,
        confidence: confidenceFromHits(hits),
        bestFor: rule.bestFor,
        avoidIf: rule.avoidIf,
      });
    }
  }

  for (const [needle, label] of EXTRA_KEYWORDS) {
    if (text.includes(needle)) {
      matchedCategories.push({
        id: needle,
        label,
        score: 1,
        confidence: 38,
        bestFor: [],
        avoidIf: [],
      });
    }
  }

  if (!matchedCategories.length) {
    const brandMatch = BRAND_DEFAULTS.find((rule) => text.includes(rule.needle));
    if (brandMatch) {
      matchedCategories.push({
        id: brandMatch.needle,
        label: brandMatch.label,
        score: 1,
        confidence: brandMatch.confidence,
        bestFor: [],
        avoidIf: [],
      });
    }
  }

  const prioritized = matchedCategories.sort((a, b) => b.score - a.score || b.confidence - a.confidence);
  const primary = prioritized[0] || {
    id: "unknown",
    label: "Unknown / Inferred",
    score: 0,
    confidence: 20,
    bestFor: ["Needs more metadata"],
    avoidIf: ["Tuning is not clearly inferred from the current catalog data."],
  };

  const secondary = prioritized.slice(1, 3);
  const signature = buildSignature(text, primary.label);
  const listenNotes = buildListenNotes(primary.label, text);

  return {
    primary,
    secondary,
    signature,
    listenNotes,
    source: "inferred-from-recorded-data",
    confidence: primary.confidence,
    analyzedAt: new Date().toISOString(),
  };
}

function buildSignature(text, label) {
  if (label === "Basshead") return ["Sub-bass lift", "Bold macrodynamics", "High energy"];
  if (label === "Warm Neutral") return ["Smooth lows", "Easy mids", "Non-fatiguing"];
  if (label === "Neutral / Studio") return ["Balanced mids", "Controlled bass", "Clean separation"];
  if (label === "Bright / Treble") return ["Airy top-end", "Detail emphasis", "Fast attack"];
  if (label === "V-Shaped") return ["Bass + sparkle", "Recessed mids", "Exciting presentation"];
  if (label === "Vocal-Forward") return ["Forward mids", "Intimate vocals", "Dialogue clarity"];
  if (text.includes("technical")) return ["Resolution focused", "Layering first", "Strong imaging"];
  return ["General purpose", "Needs more metadata", "Review once measurements are added"];
}

function buildListenNotes(label, text) {
  const base = {
    "Basshead": "Best when you want impact and fun over strict neutrality.",
    "Warm Neutral": "A friendly tuning for long, easy listening sessions.",
    "Neutral / Studio": "Good when you want a more honest, reference-style presentation.",
    "Bright / Treble": "Prioritizes clarity and sparkle, but can be fatiguing for sensitive listeners.",
    "V-Shaped": "A lively signature that boosts bass and treble excitement.",
    "Vocal-Forward": "Keeps voices and center instruments in front of the mix.",
  };
  return base[label] || (text.includes("technical") ? "Likely built for resolution and layering." : "Tuning is inferred from catalog metadata.");
}

export function buildCatalogInsights(items) {
  const buckets = new Map();
  let analyzed = 0;

  for (const item of items) {
    const analysis = analyzeTuning(item);
    analyzed += 1;
    const key = analysis.primary.label;
    buckets.set(key, (buckets.get(key) || 0) + 1);
  }

  const sorted = [...buckets.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return {
    analyzed,
    categories: sorted,
    topCategory: sorted[0] || { label: "Unknown / Inferred", count: 0 },
  };
}
