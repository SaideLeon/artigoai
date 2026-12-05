export type SitemapPostEntry = {
  url: string;
  titleHint: string;
  lastmod?: string;
};

export type InlineTextSegment =
  | { type: "text"; value: string }
  | { type: "link"; label: string; url: string };

export type InlineRichPart = {
  type: "text" | "bold";
  value: string;
};

export type InlineRichSegment =
  | { type: "text"; value: string }
  | { type: "bold"; value: string }
  | { type: "lineBreak"; raw: "<br>" | "<br/>" | "<br />" }
  | {
      type: "link";
      label: string;
      url: string;
      bold?: boolean;
      parts?: InlineRichPart[];
    };

export type ContextualLinkCandidate = {
  titulo: string;
  url: string;
  origem: "blog" | "referencia";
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

export function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizeBlogOriginInput(rawInput: string): string {
  const trimmed = (rawInput || "").trim();
  if (!trimmed) return "";
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed.replace(/^\/+/, "")}`;
    const u = new URL(withScheme);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return "";
  }
}

export function isUrlFromBlogOrigin(
  candidateUrl: string,
  blogOriginOrUrl: string
): boolean {
  if (!isSafeHttpUrl(candidateUrl)) return false;
  const normalizedOrigin = normalizeBlogOriginInput(blogOriginOrUrl);
  if (!normalizedOrigin) return false;
  try {
    const candHost = new URL(candidateUrl.trim()).hostname
      .toLowerCase()
      .replace(/^www\./, "");
    const blogHost = new URL(normalizedOrigin).hostname
      .toLowerCase()
      .replace(/^www\./, "");
    if (!candHost || !blogHost) return false;
    return candHost === blogHost;
  } catch {
    return false;
  }
}

export function filterOwnBlogLinks<T extends { url: string }>(
  entries: T[] = [],
  blogOriginOrUrl: string
): T[] {
  const normalizedOrigin = normalizeBlogOriginInput(blogOriginOrUrl);
  if (!normalizedOrigin || !Array.isArray(entries)) return [];
  const seen = new Set<string>();
  const filtered: T[] = [];
  for (const item of entries) {
    if (!item?.url || !isUrlFromBlogOrigin(item.url, normalizedOrigin)) {
      continue;
    }
    const cleanUrl = item.url.trim();
    const key = cleanUrl.replace(/\/+$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    filtered.push({ ...item, url: cleanUrl });
  }
  return filtered;
}

export function parseInlineMarkdownLinks(text: string): InlineTextSegment[] {
  if (!text) return [];
  const segments: InlineTextSegment[] = [];
  const regex = /(!?)\[([^\]\n]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)\)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const [fullMatch, bang, label, rawUrl] = match;
    if (bang === "!") {
      // Leave image markdown untouched as plain text
      continue;
    }

    if (match.index > lastIndex) {
      segments.push({
        type: "text",
        value: text.slice(lastIndex, match.index),
      });
    }

    const cleanLabel = label.trim();
    const cleanUrl = rawUrl.trim();
    if (cleanLabel && isSafeHttpUrl(cleanUrl)) {
      segments.push({
        type: "link",
        label: cleanLabel,
        url: cleanUrl,
      });
    } else {
      // Block unsafe URL protocols (javascript:, data:, etc.) and degrade gracefully to anchor text
      segments.push({
        type: "text",
        value: cleanLabel || fullMatch,
      });
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({
      type: "text",
      value: text.slice(lastIndex),
    });
  }

  return segments;
}

export function cleanHeadingAsterisks(text: string): string {
  if (!text) return "";
  return text
    .replace(/<\/?(?:strong|b)>/gi, "")
    .replace(/\*+/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function convertAsterisksToHtmlBold(text: string): string {
  if (!text || !text.includes("*")) return text ?? "";

  const maskedUrls: string[] = [];
  const maskToken = (idx: number) => `\uE000URL_${idx}\uE001`;

  // Protect URLs inside [label](url) and standalone http(s) URLs so query/path characters are never altered
  const masked = text.replace(
    /(!?\[[^\]\n]+\]\()((?:[^()\s]+|\([^()\s]*\))+)(\))|(https?:\/\/[^\s<>"')]+)/g,
    (full, prefix, linkUrl, suffix, bareUrl) => {
      if (typeof linkUrl === "string" && prefix && suffix) {
        const idx = maskedUrls.length;
        maskedUrls.push(linkUrl);
        return `${prefix}${maskToken(idx)}${suffix}`;
      }
      if (typeof bareUrl === "string") {
        const idx = maskedUrls.length;
        maskedUrls.push(bareUrl);
        return maskToken(idx);
      }
      return full;
    }
  );

  let converted = masked
    // Markdown bullet lines "* item" -> "• item"
    .replace(/^([ \t]*)\*([ \t]+)/gm, "$1• ")
    // ***bold*** -> <strong>bold</strong>
    .replace(/\*{3}([^*\n]+?)\*{3}/g, "<strong>$1</strong>")
    // **bold** -> <strong>bold</strong>
    .replace(/\*\*((?:[^*\n]|\*(?!\*))+?)\*\*/g, "<strong>$1</strong>")
    // *bold* -> <strong>bold</strong> (never matching stray "* space" tokens)
    .replace(/\*([^*\s\n](?:[^*\n]*?[^*\s\n])?)\*/g, "<strong>$1</strong>")
    // Strip any leftover orphan asterisks so no literal '*' leaks into the article
    .replace(/\*/g, "")
    // Remove accidental empty <strong></strong> tags or collapse duplicate spaces caused by orphan '*'
    .replace(/<strong>\s*<\/strong>/gi, "")
    .replace(/(\S)[ \t]{2,}/g, "$1 ");

  // Flatten redundant nested <strong><strong>...</strong></strong> if any existed
  converted = converted.replace(
    /<strong>((?:(?!<\/?strong>).)*?)<strong>((?:(?!<\/?strong>).)*?)<\/strong>((?:(?!<\/?strong>).)*?)<\/strong>/gi,
    "<strong>$1$2$3</strong>"
  );

  return converted.replace(/\uE000URL_(\d+)\uE001/g, (_, idxStr) => {
    const idx = Number(idxStr);
    return maskedUrls[idx] ?? "";
  });
}

export function normalizeArticleAsterisksToHtmlBold<
  T extends {
    titulo: string;
    descricao: string;
    secoes: Array<{ titulo: string; texto?: string }>;
    totalPalavras?: number;
  }
>(artigo: T): { artigo: T; changed: boolean } {
  const nextTitulo = cleanHeadingAsterisks(artigo.titulo);
  const nextDescricao = convertAsterisksToHtmlBold(artigo.descricao ?? "");
  let changed =
    nextTitulo !== artigo.titulo || nextDescricao !== (artigo.descricao ?? "");

  const nextSecoes = artigo.secoes.map((sec) => {
    const nextSecTitulo = cleanHeadingAsterisks(sec.titulo);
    const rawTexto = sec.texto;
    const nextTexto =
      typeof rawTexto === "string"
        ? convertAsterisksToHtmlBold(rawTexto)
        : rawTexto;
    if (nextSecTitulo !== sec.titulo || nextTexto !== rawTexto) {
      changed = true;
    }
    if (nextSecTitulo === sec.titulo && nextTexto === rawTexto) {
      return sec;
    }
    return {
      ...sec,
      titulo: nextSecTitulo,
      texto: nextTexto,
    };
  });

  if (!changed) {
    return { artigo, changed: false };
  }

  const nextTotalPalavras = nextSecoes.reduce(
    (sum, s) =>
      sum +
      stripInlineFormatting(s.texto ?? "")
        .trim()
        .split(/\s+/)
        .filter(Boolean).length,
    0
  );

  return {
    artigo: {
      ...artigo,
      titulo: nextTitulo,
      descricao: nextDescricao,
      secoes: nextSecoes,
      ...(typeof artigo.totalPalavras === "number"
        ? { totalPalavras: nextTotalPalavras }
        : {}),
    },
    changed: true,
  };
}

function splitTextWithInlineAsteriskBold(
  text: string,
  baseBold: boolean
): InlineRichPart[] {
  if (!text) return [];
  const out: InlineRichPart[] = [];
  if (baseBold) {
    const cleaned = text.replace(/\*+/g, "");
    if (cleaned) out.push({ type: "bold", value: cleaned });
    return out;
  }

  const mdBoldRegex =
    /\*{3}([^*\n]+?)\*{3}|\*\*((?:[^*\n]|\*(?!\*))+?)\*\*|\*([^*\s\n](?:[^*\n]*?[^*\s\n])?)\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = mdBoldRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const plain = text.slice(lastIndex, match.index).replace(/\*/g, "");
      if (plain) out.push({ type: "text", value: plain });
    }
    const inner = (match[1] ?? match[2] ?? match[3] ?? "").replace(/\*/g, "");
    if (inner) {
      out.push({ type: "bold", value: inner });
    }
    lastIndex = mdBoldRegex.lastIndex;
  }
  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex).replace(/\*/g, "");
    if (tail) out.push({ type: "text", value: tail });
  }
  return out;
}

function splitHtmlTagsAndAsterisks(
  text: string,
  initialBold: boolean
): {
  segments: Array<InlineRichPart | { type: "lineBreak"; raw: "<br>" | "<br/>" | "<br />" }>;
  endingBold: boolean;
} {
  if (!text) return { segments: [], endingBold: initialBold };
  const segments: Array<
    InlineRichPart | { type: "lineBreak"; raw: "<br>" | "<br/>" | "<br />" }
  > = [];
  const tagRegex = /<(\/?)(?:strong|b)>|(<br\s*\/?>)/gi;
  let inBold = initialBold;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push(
        ...splitTextWithInlineAsteriskBold(
          text.slice(lastIndex, match.index),
          inBold
        )
      );
    }
    if (match[2]) {
      const lower = match[2].toLowerCase();
      const raw: "<br>" | "<br/>" | "<br />" =
        lower === "<br/>" ? "<br/>" : lower.includes("/") ? "<br />" : "<br>";
      segments.push({ type: "lineBreak", raw });
    } else {
      inBold = match[1] !== "/";
    }
    lastIndex = tagRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push(
      ...splitTextWithInlineAsteriskBold(text.slice(lastIndex), inBold)
    );
  }

  return { segments, endingBold: inBold };
}

export function parseInlineRichSegments(text: string): InlineRichSegment[] {
  if (!text) return [];
  const linkSegments = parseInlineMarkdownLinks(text);
  const out: InlineRichSegment[] = [];
  let inHtmlBold = false;

  for (const seg of linkSegments) {
    if (seg.type === "text") {
      const { segments, endingBold } = splitHtmlTagsAndAsterisks(
        seg.value,
        inHtmlBold
      );
      inHtmlBold = endingBold;
      for (const item of segments) {
        out.push(item);
      }
      continue;
    }

    const { segments: rawLabelParts } = splitHtmlTagsAndAsterisks(
      seg.label,
      inHtmlBold
    );
    const labelParts: InlineRichPart[] = rawLabelParts.filter(
      (p): p is InlineRichPart => p.type === "text" || p.type === "bold"
    );
    const cleanLabel =
      labelParts.length > 0
        ? labelParts.map((p) => p.value).join("")
        : cleanHeadingAsterisks(seg.label);
    const allBold =
      inHtmlBold ||
      (labelParts.length > 0 && labelParts.every((p) => p.type === "bold"));

    out.push({
      type: "link",
      label: cleanLabel,
      url: seg.url,
      bold: allBold,
      parts: labelParts,
    });
  }

  return out;
}

export function stripMarkdownLinks(text: string): string {
  if (!text) return "";
  return text.replace(
    /(?<!!)\[([^\]\n]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)\)/g,
    "$1"
  );
}

export function stripInlineFormatting(text: string): string {
  if (!text) return "";
  return stripMarkdownLinks(text)
    .replace(/<\/?(?:strong|b)>/gi, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\*+/g, "");
}

export function extractInlineLinkUrls(text: string): string[] {
  if (!text) return [];
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const seg of parseInlineMarkdownLinks(text)) {
    if (seg.type !== "link") continue;
    const norm = seg.url.replace(/\/+$/, "");
    if (!seen.has(norm)) {
      seen.add(norm);
      urls.push(seg.url);
    }
  }
  return urls;
}

export function renderParagraphWithLinksToHtml(
  paragraph: string,
  escapeHtmlFn: (value: string) => string
): string {
  return renderParagraphRichToHtml(paragraph, escapeHtmlFn);
}

export function renderParagraphRichToHtml(
  paragraph: string,
  escapeHtmlFn: (value: string) => string
): string {
  const normalized = convertAsterisksToHtmlBold(paragraph);
  const segments = parseInlineRichSegments(normalized);
  if (segments.length === 0) return "";
  return segments
    .map((seg) => {
      if (seg.type === "text") {
        return escapeHtmlFn(seg.value);
      }
      if (seg.type === "bold") {
        return `<strong>${escapeHtmlFn(seg.value)}</strong>`;
      }
      if (seg.type === "lineBreak") {
        return seg.raw;
      }
      const linkInner =
        seg.parts && seg.parts.length > 0
          ? seg.parts
              .map((part) =>
                part.type === "bold"
                  ? `<strong>${escapeHtmlFn(part.value)}</strong>`
                  : escapeHtmlFn(part.value)
              )
              .join("")
          : seg.bold
          ? `<strong>${escapeHtmlFn(seg.label)}</strong>`
          : escapeHtmlFn(seg.label);

      if (!isSafeHttpUrl(seg.url)) {
        return linkInner;
      }
      return `<a href="${escapeHtmlFn(
        seg.url
      )}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline;text-decoration-color:rgba(14,165,233,0.55);text-underline-offset:3px">${linkInner}</a>`;
    })
    .join("");
}

export function buildContextualLinkCandidates(params: {
  ownBlogLinks?: SitemapPostEntry[];
  referenceFontes?: Array<{ titulo: string; url: string }>;
  usedUrls?: string[];
  maxBlogLinks?: number;
  maxRefLinks?: number;
}): ContextualLinkCandidate[] {
  const {
    ownBlogLinks = [],
    referenceFontes = [],
    usedUrls = [],
    maxBlogLinks = 6,
    maxRefLinks = 5,
  } = params;

  const usedSet = new Set(
    usedUrls
      .filter((u) => typeof u === "string" && u.trim())
      .map((u) => u.trim().replace(/\/+$/, ""))
  );
  const seenSet = new Set<string>();
  const out: ContextualLinkCandidate[] = [];

  let addedBlog = 0;
  for (const entry of ownBlogLinks) {
    if (addedBlog >= maxBlogLinks) break;
    if (!entry?.url || !isSafeHttpUrl(entry.url)) continue;
    const norm = entry.url.trim().replace(/\/+$/, "");
    if (usedSet.has(norm) || seenSet.has(norm)) continue;
    const titulo = (entry.titleHint || extractSlugTopicFromUrl(entry.url)).trim();
    if (!titulo) continue;
    seenSet.add(norm);
    addedBlog++;
    out.push({
      titulo: titulo.slice(0, 140),
      url: entry.url.trim(),
      origem: "blog",
    });
  }

  let addedRef = 0;
  for (const ref of referenceFontes) {
    if (addedRef >= maxRefLinks) break;
    if (!ref?.url || !isSafeHttpUrl(ref.url)) continue;
    const norm = ref.url.trim().replace(/\/+$/, "");
    if (usedSet.has(norm) || seenSet.has(norm)) continue;
    const titulo = (ref.titulo || extractSlugTopicFromUrl(ref.url) || ref.url).trim();
    seenSet.add(norm);
    addedRef++;
    out.push({
      titulo: titulo.slice(0, 140),
      url: ref.url.trim(),
      origem: "referencia",
    });
  }

  return out;
}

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
