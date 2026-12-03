import {
  assertSafeExternalUrl,
  fetchWithSafeRedirects,
} from "@/lib/link-scraper";

export type SitemapPostEntry = {
  url: string;
  titleHint: string;
  lastmod?: string;
};

export type ParsedSitemapResult = {
  kind: "sitemapindex" | "urlset" | "feed" | "unknown";
  childSitemaps: string[];
  urls: SitemapPostEntry[];
};

export type BlogSitemapDiscoveryResult = {
  siteOrigin: string;
  rootHostname: string;
  siteTitle: string;
  siteDescription: string;
  sitemapsScanned: string[];
  totalUrlsFound: number;
  postUrls: SitemapPostEntry[];
};

const MAX_CHILD_SITEMAPS = 25;
const MAX_CRAWL_DEPTH = 2;
const MAX_TOTAL_POST_URLS = 1500;
const SITEMAP_MAX_BYTES = 3_000_000;
const SITEMAP_TIMEOUT_MS = 10_000;
const CHILD_BATCH_SIZE = 4;

const XML_ACCEPT_HEADER =
  "application/xml,text/xml,application/rss+xml,application/atom+xml,text/plain;q=0.8,*/*;q=0.5";

const NON_EDITORIAL_PATH_PATTERNS = [
  /^\/?$/,
  /^\/(tag|tags|category|categories|categoria|categorias|author|autor|search|busca|wp-content|wp-includes|wp-json|cdn-cgi|feed|feeds|comments|archive)\b/i,
  /^\/p\/(sobre|about|contato|contact|privacidade|privacy|politica-de-privacidade|termos|terms|aviso-legal|disclaimer)/i,
  /\/(politica-de-privacidade|privacy-policy|termos-de-uso|terms-of-service|contato|contact-us|sobre-nos|about-us)\/?$/i,
  /\.(jpg|jpeg|png|webp|gif|svg|ico|pdf|css|js|xml|json|zip|mp3|mp4|woff2?)$/i,
];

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

function decodeXmlEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .trim();
}

function stripWww(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, "").replace(/^www\./, "");
}

export function isSameSiteDomain(
  candidateUrl: string,
  rootHostname: string
): boolean {
  try {
    const candidate = new URL(candidateUrl);
    if (candidate.protocol !== "http:" && candidate.protocol !== "https:") {
      return false;
    }
    const base = stripWww(rootHostname);
    const target = stripWww(candidate.hostname);
    if (!base || !target) return false;
    return target === base || target.endsWith(`.${base}`);
  } catch {
    return false;
  }
}

export function normalizeBlogSiteAndSitemapInput(rawInput: string): {
  siteOrigin: string;
  rootHostname: string;
  explicitSitemapProvided: boolean;
  candidateSitemapUrls: string[];
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("Informe o link do blog ou do arquivo /sitemap.xml.");
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed.replace(/^\/+/, "")}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error("Link inválido. Informe uma URL válida como https://exemplo.com/sitemap.xml.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Apenas links HTTP ou HTTPS são permitidos.");
  }

  const siteOrigin = `${parsed.protocol}//${parsed.host}`;
  const rootHostname = parsed.hostname.toLowerCase();
  const pathnameLower = parsed.pathname.toLowerCase();
  const explicitSitemapProvided =
    pathnameLower.endsWith(".xml") ||
    pathnameLower.includes("sitemap") ||
    pathnameLower.includes("atom.xml") ||
    pathnameLower.includes("feeds/posts");

  const candidates: string[] = [];
  const pushUnique = (u: string) => {
    try {
      const canonical = new URL(u).toString();
      if (!candidates.includes(canonical)) {
        candidates.push(canonical);
      }
    } catch {
      // ignore
    }
  };

  if (explicitSitemapProvided) {
    pushUnique(parsed.toString());
  }

  pushUnique(`${siteOrigin}/sitemap.xml`);
  pushUnique(`${siteOrigin}/sitemap_index.xml`);
  pushUnique(`${siteOrigin}/sitemap-index.xml`);
  pushUnique(`${siteOrigin}/post-sitemap.xml`);
  pushUnique(`${siteOrigin}/wp-sitemap.xml`);
  pushUnique(
    `${siteOrigin}/atom.xml?redirect=false&start-index=1&max-results=150`
  );

  return {
    siteOrigin,
    rootHostname,
    explicitSitemapProvided,
    candidateSitemapUrls: candidates,
  };
}

export function isEditorialPostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const path = parsed.pathname || "/";
    for (const pattern of NON_EDITORIAL_PATH_PATTERNS) {
      if (pattern.test(path)) return false;
    }
    if (parsed.searchParams.has("replytocom") || parsed.searchParams.has("share")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function extractSlugTopicFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    let pathname = decodeURIComponent(parsed.pathname || "");
    pathname = pathname
      .replace(/\/index\.(html?|php|aspx?)$/i, "")
      .replace(/\.(html?|php|aspx?)$/i, "")
      .replace(/\/+$/, "");

    // Strip leading Blogger /year/month or WordPress /year/month/day or /p/ prefix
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

function extractTagValue(block: string, localTagName: string): string {
  const re = new RegExp(
    `<(?:[a-z0-9_-]+:)?${localTagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?${localTagName}>`,
    "i"
  );
  const match = block.match(re);
  return match?.[1] ? decodeXmlEntities(match[1]) : "";
}

function resolveMaybeRelativeUrl(rawLoc: string, baseUrl: string): string | null {
  const cleaned = decodeXmlEntities(rawLoc).replace(/\s+/g, "");
  if (!cleaned) return null;
  try {
    const resolved = new URL(cleaned, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

export function parseSitemapXml(
  xmlText: string,
  baseUrl: string
): ParsedSitemapResult {
  if (!xmlText || typeof xmlText !== "string") {
    return { kind: "unknown", childSitemaps: [], urls: [] };
  }

  const cleanXml = xmlText.replace(/<!--[\s\S]*?-->/g, " ");
  const hasSitemapIndex = /<(?:[a-z0-9_-]+:)?sitemapindex\b/i.test(cleanXml);
  const hasUrlset = /<(?:[a-z0-9_-]+:)?urlset\b/i.test(cleanXml);
  const hasFeed = /<(?:feed|rss)\b/i.test(cleanXml);

  const childSitemaps: string[] = [];
  const urls: SitemapPostEntry[] = [];
  const seenChild = new Set<string>();
  const seenUrls = new Set<string>();

  if (hasSitemapIndex || /<(?:[a-z0-9_-]+:)?sitemap\b/i.test(cleanXml)) {
    const blockRegex =
      /<(?:[a-z0-9_-]+:)?sitemap\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?sitemap>/gi;
    let m: RegExpExecArray | null;
    while ((m = blockRegex.exec(cleanXml)) !== null) {
      const rawLoc = extractTagValue(m[1], "loc");
      const resolved = resolveMaybeRelativeUrl(rawLoc, baseUrl);
      if (resolved && !seenChild.has(resolved)) {
        seenChild.add(resolved);
        childSitemaps.push(resolved);
      }
    }
  }

  if (hasUrlset || /<(?:[a-z0-9_-]+:)?url\b/i.test(cleanXml)) {
    const urlBlockRegex =
      /<(?:[a-z0-9_-]+:)?url\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?url>/gi;
    let m: RegExpExecArray | null;
    while ((m = urlBlockRegex.exec(cleanXml)) !== null) {
      const rawLoc = extractTagValue(m[1], "loc");
      const resolved = resolveMaybeRelativeUrl(rawLoc, baseUrl);
      if (!resolved || seenUrls.has(resolved)) continue;
      if (!isEditorialPostUrl(resolved)) continue;

      seenUrls.add(resolved);
      const lastmod = extractTagValue(m[1], "lastmod") || undefined;
      const imageCaption =
        extractTagValue(m[1], "title") || extractTagValue(m[1], "caption");
      const titleHint =
        imageCaption.trim() || extractSlugTopicFromUrl(resolved);
      if (!titleHint) continue;

      urls.push({
        url: resolved,
        titleHint: titleHint.slice(0, 160),
        lastmod: lastmod ? lastmod.slice(0, 40) : undefined,
      });
    }
  }

  // Fallback for Blogger Atom or RSS feeds if no <urlset> entries were found
  if (hasFeed && urls.length === 0 && childSitemaps.length === 0) {
    const entryRegex = /<(?:entry|item)\b[^>]*>([\s\S]*?)<\/(?:entry|item)>/gi;
    let m: RegExpExecArray | null;
    while ((m = entryRegex.exec(cleanXml)) !== null) {
      const block = m[1];
      const title = extractTagValue(block, "title").replace(/<[^>]+>/g, "").trim();
      const updated =
        extractTagValue(block, "published") ||
        extractTagValue(block, "updated") ||
        extractTagValue(block, "pubDate");
      const atomAltMatch =
        block.match(
          /<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["'][^>]*>/i
        ) ??
        block.match(
          /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']alternate["'][^>]*>/i
        );
      const rawLink = atomAltMatch?.[1] || extractTagValue(block, "link");
      const resolved = resolveMaybeRelativeUrl(rawLink, baseUrl);
      if (!resolved || seenUrls.has(resolved)) continue;
      if (!isEditorialPostUrl(resolved)) continue;

      seenUrls.add(resolved);
      const titleHint = title || extractSlugTopicFromUrl(resolved);
      if (!titleHint) continue;

      urls.push({
        url: resolved,
        titleHint: titleHint.slice(0, 160),
        lastmod: updated ? updated.slice(0, 40) : undefined,
      });
    }
  }

  const kind: ParsedSitemapResult["kind"] =
    childSitemaps.length > 0
      ? "sitemapindex"
      : urls.length > 0
      ? hasFeed && !hasUrlset
        ? "feed"
        : "urlset"
      : hasSitemapIndex
      ? "sitemapindex"
      : hasUrlset
      ? "urlset"
      : hasFeed
      ? "feed"
      : "unknown";

  return { kind, childSitemaps, urls };
}

function parseSitemapsFromRobotsTxt(
  robotsText: string,
  baseOrigin: string,
  rootHostname: string
): string[] {
  const results: string[] = [];
  for (const line of robotsText.split(/\r?\n/)) {
    const match = line.match(/^\s*Sitemap:\s*(\S+)/i);
    if (!match?.[1]) continue;
    const resolved = resolveMaybeRelativeUrl(match[1], baseOrigin);
    if (
      resolved &&
      isSameSiteDomain(resolved, rootHostname) &&
      !results.includes(resolved)
    ) {
      results.push(resolved);
    }
  }
  return results;
}

function extractHomepageMetadata(html: string): {
  title: string;
  description: string;
} {
  const rawTitle = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  const title = decodeXmlEntities(rawTitle.replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);

  const metaDesc =
    html.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["'][^>]*>/i
    )?.[1] ??
    html.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["'][^>]*>/i
    )?.[1] ??
    html.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["'][^>]*>/i
    )?.[1] ??
    "";

  const description = decodeXmlEntities(metaDesc)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 260);

  return { title, description };
}

async function fetchXmlSafely(url: string): Promise<{
  finalUrl: string;
  body: string;
}> {
  const { finalUrl, body } = await fetchWithSafeRedirects(url, {
    maxBytes: SITEMAP_MAX_BYTES,
    timeoutMs: SITEMAP_TIMEOUT_MS,
    accept: XML_ACCEPT_HEADER,
  });
  return { finalUrl, body };
}

export async function discoverBlogSitemapData(
  rawInput: string
): Promise<BlogSitemapDiscoveryResult> {
  const normalized = normalizeBlogSiteAndSitemapInput(rawInput);

  // SSRF verification up front on the root domain
  await assertSafeExternalUrl(normalized.siteOrigin);

  // Fetch homepage metadata in parallel (non-fatal if blocked)
  const homeMetaPromise = fetchWithSafeRedirects(normalized.siteOrigin, {
    maxBytes: 400_000,
    timeoutMs: 6_000,
  })
    .then((res) => extractHomepageMetadata(res.body))
    .catch(() => ({ title: "", description: "" }));

  const scannedSitemaps = new Set<string>();
  const sitemapsScannedList: string[] = [];
  const collectedUrlsMap = new Map<string, SitemapPostEntry>();

  const crawlQueue: Array<{ url: string; depth: number }> = [];
  let rootParsed: ParsedSitemapResult | null = null;
  let lastErrorMessage = "";

  // 1) Try primary/explicit candidate sitemap URLs until one yields valid sitemap XML
  for (const candidateUrl of normalized.candidateSitemapUrls) {
    if (scannedSitemaps.has(candidateUrl)) continue;
    try {
      await assertSafeExternalUrl(candidateUrl);
      const { finalUrl, body } = await fetchXmlSafely(candidateUrl);
      if (!isSameSiteDomain(finalUrl, normalized.rootHostname)) {
        continue;
      }
      const parsed = parseSitemapXml(body, finalUrl);
      if (parsed.kind !== "unknown") {
        scannedSitemaps.add(candidateUrl);
        scannedSitemaps.add(finalUrl);
        sitemapsScannedList.push(finalUrl);
        rootParsed = parsed;

        for (const entry of parsed.urls) {
          if (
            isSameSiteDomain(entry.url, normalized.rootHostname) &&
            collectedUrlsMap.size < MAX_TOTAL_POST_URLS
          ) {
            collectedUrlsMap.set(entry.url, entry);
          }
        }
        for (const child of parsed.childSitemaps) {
          if (
            isSameSiteDomain(child, normalized.rootHostname) &&
            !scannedSitemaps.has(child)
          ) {
            crawlQueue.push({ url: child, depth: 1 });
          }
        }
        break;
      }
    } catch (err) {
      lastErrorMessage = (err as Error).message;
    }
  }

  // 2) Fallback: check /robots.txt Sitemap directives if direct candidates failed
  if (!rootParsed) {
    try {
      const robotsUrl = `${normalized.siteOrigin}/robots.txt`;
      const { finalUrl, body } = await fetchWithSafeRedirects(robotsUrl, {
        maxBytes: 250_000,
        timeoutMs: 5_000,
        accept: "text/plain,*/*;q=0.5",
      });
      if (isSameSiteDomain(finalUrl, normalized.rootHostname)) {
        const robotsSitemaps = parseSitemapsFromRobotsTxt(
          body,
          normalized.siteOrigin,
          normalized.rootHostname
        );
        for (const rSitemap of robotsSitemaps) {
          if (scannedSitemaps.has(rSitemap)) continue;
          try {
            const { finalUrl: sFinal, body: sBody } = await fetchXmlSafely(rSitemap);
            if (!isSameSiteDomain(sFinal, normalized.rootHostname)) continue;
            const parsed = parseSitemapXml(sBody, sFinal);
            if (parsed.kind !== "unknown") {
              scannedSitemaps.add(rSitemap);
              scannedSitemaps.add(sFinal);
              sitemapsScannedList.push(sFinal);
              rootParsed = parsed;
              for (const entry of parsed.urls) {
                if (
                  isSameSiteDomain(entry.url, normalized.rootHostname) &&
                  collectedUrlsMap.size < MAX_TOTAL_POST_URLS
                ) {
                  collectedUrlsMap.set(entry.url, entry);
                }
              }
              for (const child of parsed.childSitemaps) {
                if (
                  isSameSiteDomain(child, normalized.rootHostname) &&
                  !scannedSitemaps.has(child)
                ) {
                  crawlQueue.push({ url: child, depth: 1 });
                }
              }
              break;
            }
          } catch (err) {
            lastErrorMessage = (err as Error).message;
          }
        }
      }
    } catch {
      // ignore robots.txt failure
    }
  }

  if (!rootParsed) {
    throw new Error(
      lastErrorMessage
        ? `Não foi possível ler o sitemap deste site (${lastErrorMessage}). Verifique se o endereço possui /sitemap.xml acessível publicamente.`
        : "Não foi possível localizar um arquivo /sitemap.xml válido neste endereço."
    );
  }

  // 3) Recursively crawl child sitemaps (supports Blogger sitemap.xml?page=1, ?page=2, etc.)
  while (
    crawlQueue.length > 0 &&
    sitemapsScannedList.length < MAX_CHILD_SITEMAPS &&
    collectedUrlsMap.size < MAX_TOTAL_POST_URLS
  ) {
    const remainingSlots = MAX_CHILD_SITEMAPS - sitemapsScannedList.length;
    const batch = crawlQueue.splice(0, Math.min(CHILD_BATCH_SIZE, remainingSlots));

    const results = await Promise.allSettled(
      batch.map(async (item) => {
        if (scannedSitemaps.has(item.url)) return null;
        if (!isSameSiteDomain(item.url, normalized.rootHostname)) return null;
        scannedSitemaps.add(item.url);

        await assertSafeExternalUrl(item.url);
        const { finalUrl, body } = await fetchXmlSafely(item.url);
        if (!isSameSiteDomain(finalUrl, normalized.rootHostname)) return null;
        scannedSitemaps.add(finalUrl);

        return {
          finalUrl,
          depth: item.depth,
          parsed: parseSitemapXml(body, finalUrl),
        };
      })
    );

    for (const res of results) {
      if (res.status !== "fulfilled" || !res.value) continue;
      const { finalUrl, depth, parsed } = res.value;
      if (parsed.kind === "unknown") continue;

      if (!sitemapsScannedList.includes(finalUrl)) {
        sitemapsScannedList.push(finalUrl);
      }

      for (const entry of parsed.urls) {
        if (
          isSameSiteDomain(entry.url, normalized.rootHostname) &&
          collectedUrlsMap.size < MAX_TOTAL_POST_URLS
        ) {
          collectedUrlsMap.set(entry.url, entry);
        }
      }

      if (depth < MAX_CRAWL_DEPTH) {
        for (const grandChild of parsed.childSitemaps) {
          if (
            isSameSiteDomain(grandChild, normalized.rootHostname) &&
            !scannedSitemaps.has(grandChild) &&
            crawlQueue.length < MAX_CHILD_SITEMAPS * 2
          ) {
            crawlQueue.push({ url: grandChild, depth: depth + 1 });
          }
        }
      }
    }
  }

  const allEntries = Array.from(collectedUrlsMap.values());
  allEntries.sort((a, b) => {
    const ta = a.lastmod ? Date.parse(a.lastmod) : 0;
    const tb = b.lastmod ? Date.parse(b.lastmod) : 0;
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });

  const homeMeta = await homeMetaPromise;

  return {
    siteOrigin: normalized.siteOrigin,
    rootHostname: normalized.rootHostname,
    siteTitle: homeMeta.title || normalized.rootHostname,
    siteDescription: homeMeta.description || "",
    sitemapsScanned: sitemapsScannedList,
    totalUrlsFound: allEntries.length,
    postUrls: allEntries,
  };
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

function tokenizeTopicWords(topic: string): string[] {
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

    // Exact substring containment for substantive titles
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

export function selectDiverseSitemapSample(
  entries: SitemapPostEntry[],
  maxItems = 110
): SitemapPostEntry[] {
  if (entries.length <= maxItems) return entries;

  // Pick newest half + evenly sampled remainder across entire archive
  const recentCount = Math.floor(maxItems * 0.6);
  const archiveCount = maxItems - recentCount;
  const recent = entries.slice(0, recentCount);
  const rest = entries.slice(recentCount);
  const step = Math.max(1, Math.floor(rest.length / archiveCount));

  const archiveSample: SitemapPostEntry[] = [];
  for (let i = 0; i < rest.length && archiveSample.length < archiveCount; i += step) {
    archiveSample.push(rest[i]);
  }
  return [...recent, ...archiveSample];
}
