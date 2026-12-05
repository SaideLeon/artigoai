export type SitemapPostEntry = {
  url: string;
  titleHint: string;
  lastmod?: string;
};

const TOPIC_STOPWORDS = new Set([
  "a",
  "ao",
  "aos",
  "as",
  "com",
  "como",
  "da",
  "das",
  "de",
  "do",
  "dos",
  "e",
  "em",
  "entre",
  "na",
  "nas",
  "no",
  "nos",
  "o",
  "os",
  "ou",
  "para",
  "pela",
  "pelas",
  "pelo",
  "pelos",
  "por",
  "qual",
  "quais",
  "que",
  "se",
  "sem",
  "sobre",
  "sua",
  "suas",
  "seu",
  "seus",
  "um",
  "uma",
  "umas",
  "uns",
  "the",
  "and",
  "for",
  "with",
  "how",
  "to",
  "in",
  "on",
  "of",
  "en",
  "el",
  "la",
  "los",
  "las",
  "del",
  "con",
  "una",
]);

export function normalizeTopicKey(topic: string): string {
  return topic
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeTopicWords(topic: string): string[] {
  const normalized = normalizeTopicKey(topic);
  if (!normalized) return [];
  return normalized
    .split(" ")
    .filter((w) => w.length >= 3 && !TOPIC_STOPWORDS.has(w));
}

export function isTopicDuplicate(
  candidate: string,
  existingTopics: Iterable<string>
): boolean {
  const candidateNorm = normalizeTopicKey(candidate);
  if (!candidateNorm) return true;
  const candidateTokens = new Set(tokenizeTopicWords(candidate));

  for (const existing of existingTopics) {
    const existingNorm = normalizeTopicKey(existing);
    if (!existingNorm) continue;

    if (candidateNorm === existingNorm) return true;

    if (
      candidateNorm.length >= 16 &&
      existingNorm.length >= 16 &&
      (candidateNorm.includes(existingNorm) || existingNorm.includes(candidateNorm))
    ) {
      return true;
    }

    const existingTokens = tokenizeTopicWords(existing);
    if (candidateTokens.size >= 3 && existingTokens.length >= 3) {
      let overlap = 0;
      const existingSet = new Set(existingTokens);
      for (const tok of candidateTokens) {
        if (existingSet.has(tok)) overlap++;
      }
      const smallerSize = Math.min(candidateTokens.size, existingSet.size);
      const unionSize = candidateTokens.size + existingSet.size - overlap;
      const containmentRatio = smallerSize > 0 ? overlap / smallerSize : 0;
      const jaccardRatio = unionSize > 0 ? overlap / unionSize : 0;

      if (jaccardRatio >= 0.65 || (overlap >= 3 && containmentRatio >= 0.78)) {
        return true;
      }
    }
  }

  return false;
}

export function extractSlugTopicFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    let pathname = decodeURIComponent(parsed.pathname || "");
    pathname = pathname
      .replace(/\/index\.(html?|php|aspx?)$/i, "")
      .replace(/\.(html?|php|aspx?)$/i, "")
      .replace(/\/+$/, "");

    pathname = pathname
      .replace(/^\/\d{4}\/\d{1,2}(?:\/\d{1,2})?\//, "/")
      .replace(/^\/(?:p|post|posts|blog|artigo|artigos)\//i, "/");

    const segments = pathname
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((s) => !/^\d{4}$/.test(s) && !/^\d{1,2}$/.test(s));

    const slug = segments[segments.length - 1] ?? "";
    if (!slug) return "";

    const words = slug
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!words) return "";
    return words.charAt(0).toUpperCase() + words.slice(1);
  } catch {
    return "";
  }
}

function stableHashNumber(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function pickRelatedSitemapLinks(params: {
  entries: SitemapPostEntry[];
  tema: string;
  descricao?: string;
  palavrasChave?: string[];
  count?: number;
  seedOffset?: number;
}): SitemapPostEntry[] {
  const {
    entries,
    tema,
    descricao = "",
    palavrasChave = [],
    count = 4,
    seedOffset = 0,
  } = params;

  const targetCount = Math.min(Math.max(count, 1), 8);
  if (!Array.isArray(entries) || entries.length === 0) return [];

  const queryTokens = Array.from(
    new Set(
      tokenizeTopicWords(
        `${tema} ${descricao} ${Array.isArray(palavrasChave) ? palavrasChave.join(" ") : ""}`
      )
    )
  );

  const seenUrls = new Set<string>();
  const scored: Array<{ entry: SitemapPostEntry; score: number; tie: number }> = [];

  for (let idx = 0; idx < entries.length; idx++) {
    const raw = entries[idx];
    if (!raw?.url || !/^https?:\/\//i.test(raw.url)) continue;
    const normUrl = raw.url.trim().replace(/\/+$/, "");
    if (seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);

    const titleHint = (raw.titleHint || extractSlugTopicFromUrl(raw.url)).trim();
    if (!titleHint) continue;
    if (tema.trim() && isTopicDuplicate(titleHint, [tema])) continue;

    const entryTokens = tokenizeTopicWords(
      `${titleHint} ${extractSlugTopicFromUrl(raw.url)}`
    );
    const entryTokenSet = new Set(entryTokens);

    let overlapScore = 0;
    for (const qTok of queryTokens) {
      if (entryTokenSet.has(qTok)) {
        overlapScore += 10;
      } else if (
        qTok.length >= 4 &&
        entryTokens.some(
          (eTok) =>
            eTok.length >= 4 &&
            (eTok.startsWith(qTok.slice(0, 4)) || qTok.startsWith(eTok.slice(0, 4)))
        )
      ) {
        overlapScore += 4;
      }
    }

    const recencyBonus = Math.max(0, 2 - idx * 0.02);
    const tie =
      stableHashNumber(`${tema}|${seedOffset}|${normUrl}`) % 1000;

    scored.push({
      entry: {
        url: raw.url.trim(),
        titleHint: titleHint.slice(0, 160),
        lastmod: raw.lastmod,
      },
      score: overlapScore + recencyBonus,
      tie,
    });
  }

  scored.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.5) {
      return b.score - a.score;
    }
    return a.tie - b.tie;
  });

  if (seedOffset > 0 && scored.length > targetCount) {
    const windowSize = Math.min(scored.length, targetCount * 4);
    const pool = scored.slice(0, windowSize);
    const start = (seedOffset * targetCount) % pool.length;
    const rotated = [...pool.slice(start), ...pool.slice(0, start)];
    return rotated.slice(0, targetCount).map((s) => s.entry);
  }

  return scored.slice(0, targetCount).map((s) => s.entry);
}

export function splitReferenceAndLeiaTambemFontes<
  T extends { titulo: string; url: string; tipo?: string }
>(fontes: T[] = []): {
  leiaTambem: T[];
  referencias: T[];
} {
  const leiaTambem: T[] = [];
  const referencias: T[] = [];
  for (const f of fontes) {
    if (!f?.url || !/^https?:\/\//i.test(f.url)) continue;
    if (f.tipo === "leia_tambem") {
      leiaTambem.push(f);
    } else {
      referencias.push(f);
    }
  }
  return { leiaTambem, referencias };
}
