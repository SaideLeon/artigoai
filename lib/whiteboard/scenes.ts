import {
  resolveWhiteboardIconName,
  sanitizeCharacterWho,
  WHITEBOARD_ACCENT_COLORS,
  type WhiteboardCharacterMood,
  type WhiteboardColor,
  type WhiteboardTransition,
} from "@/lib/whiteboard/catalog";
import type { WhiteboardWord } from "@/lib/whiteboard/srt";

export type WhiteboardElement =
  | {
      kind: "text";
      t: number;
      d: number;
      text: string;
      x: number;
      y: number;
      size: number;
      color?: WhiteboardColor;
      align?: "c" | "l";
      highlightWord?: string;
      circleWord?: string;
    }
  | {
      kind: "underline";
      t: number;
      d: number;
      x1: number;
      x2: number;
      y: number;
      color?: WhiteboardColor;
    }
  | {
      kind: "icon";
      name: string;
      t: number;
      d: number;
      x: number;
      y: number;
      size: number;
      color?: WhiteboardColor;
    }
  | {
      kind: "character";
      mood: WhiteboardCharacterMood;
      t: number;
      x: number;
      y: number;
      size: number;
      who?: string;
    }
  | {
      kind: "arrow";
      t: number;
      d: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color?: WhiteboardColor;
    }
  | {
      kind: "coinDrop";
      t: number;
      x: number;
      y: number;
      size: number;
    }
  | {
      kind: "sticker";
      t: number;
      x: number;
      y: number;
      text: string;
      color?: WhiteboardColor;
      rot?: number;
    }
  | {
      kind: "sparkle";
      t: number;
      x: number;
      y: number;
      radius: number;
    }
  | {
      kind: "cursor";
      t0: number;
      t1: number;
      x0: number;
      y0: number;
      x1: number;
      y1: number;
    }
  | {
      kind: "row";
      icon: string;
      y: number;
      t: number;
      label: string;
      color?: WhiteboardColor;
    }
  | {
      kind: "box";
      t: number;
      d: number;
      x: number;
      y: number;
      w: number;
      h: number;
      color?: WhiteboardColor;
      pulse?: boolean;
      fill?: string;
    }
  | {
      kind: "crossOut";
      t: number;
      d: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color?: WhiteboardColor;
    }
  | {
      kind: "ellipse";
      t: number;
      d: number;
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      a0?: number;
      a1?: number;
      color?: WhiteboardColor;
      width?: number;
      fill?: string;
      pop?: boolean;
    }
  | {
      kind: "path";
      t: number;
      d: number;
      strokes: number[][][];
      color?: WhiteboardColor;
      width?: number;
      fill?: string;
      pop?: boolean;
    };

export type WhiteboardScene = {
  id: string;
  label: string;
  startTime: number;
  elements: WhiteboardElement[];
};

export type WhiteboardSocialPost = {
  titulo: string;
  descricao: string;
  hashtags: string[];
};

export type WhiteboardScenePlan = {
  scenes: WhiteboardScene[];
  transitions: WhiteboardTransition[];
  keywords: string[];
  post: WhiteboardSocialPost;
};

const VALID_COLORS = new Set<WhiteboardColor>([
  "K",
  "BL",
  "RD",
  "G",
  "OR",
  "PR",
  "TL",
]);
const VALID_MOODS = new Set<WhiteboardCharacterMood>(["fw", "ft", "fi", "fm", "fs"]);
const VALID_TRANSITIONS = new Set<WhiteboardTransition>(["w", "z", "p"]);

const COLOR_CARD_TINTS: Record<WhiteboardColor, string> = {
  K: "rgba(241,245,249,0.72)",
  BL: "rgba(219,234,254,0.68)",
  RD: "rgba(254,226,226,0.66)",
  G: "rgba(220,252,231,0.68)",
  OR: "rgba(255,237,213,0.72)",
  PR: "rgba(237,233,254,0.72)",
  TL: "rgba(207,250,254,0.72)",
};

const STOPWORDS = new Set([
  "a", "o", "e", "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas",
  "um", "uma", "uns", "umas", "que", "se", "por", "para", "pra", "com", "sem",
  "como", "mais", "mas", "ou", "ao", "aos", "as", "os", "ele", "ela", "eles",
  "elas", "voce", "voces", "seu", "sua", "seus", "suas", "meu", "minha", "isso",
  "isto", "esse", "essa", "este", "esta", "aqui", "ali", "la", "ja", "nao", "sim",
  "muito", "muita", "muitos", "muitas", "bem", "ser", "estar", "ter", "fazer",
  "vai", "vou", "pode", "tambem", "entre", "sobre", "ate", "quando", "porque",
  "the", "and", "for", "with", "that", "this", "you", "your", "are", "from",
]);

const KEYWORD_ICON_RULES: Array<{ pattern: RegExp; icon: string; color: WhiteboardColor }> = [
  { pattern: /(dinheiro|lucr|renda|salari|pagar|compra|vend|preco|fatur|milh|reais|dolar|econom)/, icon: "coin", color: "OR" },
  { pattern: /(tempo|minut|hora|segund|dia|prazo|esper|demor|rapido|veloz|pressa|agora)/, icon: "clock", color: "RD" },
  { pattern: /(ideia|pens|mente|cerebr|intelig|criativ|lembr|imag|sabed)/, icon: "cerebro", color: "PR" },
  { pattern: /(artigo|texto|escrit|escrev|redig|pagin|document|roteir|post)/, icon: "page", color: "BL" },
  { pattern: /(site|blog|internet|web|online|naveg|link|url|acess)/, icon: "brow", color: "TL" },
  { pattern: /(livr|estud|aprend|ensin|aula|curso|conhec|leitur|escola)/, icon: "book", color: "BL" },
  { pattern: /(robo|ia\b|autom|algoritm|tecnolog|futur|digital)/, icon: "robot", color: "PR" },
  { pattern: /(ferrament|ajuste|config|engrenag|sistem|process|mecan)/, icon: "engrenagem", color: "TL" },
  { pattern: /(noteb|comput|tela|pc|software|app|plataform)/, icon: "lap", color: "BL" },
  { pattern: /(celul|smartph|whats|mensag|notific)/, icon: "celular", color: "TL" },
  { pattern: /(video|camera|grav|film|youtub|shorts|reels|tiktok|cena)/, icon: "camera", color: "RD" },
  { pattern: /(voz|audio|falar|falou|ouvir|escut|podcast|microfon|narra)/, icon: "mic", color: "PR" },
  { pattern: /(cresc|grafic|result|numer|dado|metric|subir|aument|lucro)/, icon: "chart", color: "G" },
  { pattern: /(sucess|foguet|lanc|decol|escala|avanc|veloc)/, icon: "foguete", color: "OR" },
  { pattern: /(meta|objetiv|foco|alvo|pont|acert|diret)/, icon: "alvo", color: "RD" },
  { pattern: /(vitor|premi|trofe|campe|conquist|ganh|melhor)/, icon: "trofeu", color: "OR" },
  { pattern: /(erro|problem|risc|perig|alert|cuidad|falh|atenc)/, icon: "alerta", color: "RD" },
  { pattern: /(duvid|pergunt|porqu|como\b|sera|incert)/, icon: "duvida", color: "PR" },
  { pattern: /(certo|verdade|aprov|valid|confirm|pront|sim\b|facil|simpl)/, icon: "certo", color: "G" },
  { pattern: /(proibid|errad|nunca|pare|bloque|cancel)/, icon: "errado", color: "RD" },
  { pattern: /(segur|proteg|escud|defes|blind|confian)/, icon: "escudo", color: "BL" },
  { pattern: /(segred|senh|privac|tranc|fech|cadead|chav|soluc)/, icon: "chave", color: "OR" },
  { pattern: /(saud|medic|remedi|tratam|dor|clinic|hospit|curar)/, icon: "remedio", color: "RD" },
  { pattern: /(amor|corac|paix|vida|sentim|empat|carinh)/, icon: "heart", color: "RD" },
  { pattern: /(casa|lar|famili|morad|espaco)/, icon: "house", color: "OR" },
  { pattern: /(mund|planet|global|pais|viag|mapa|lugar)/, icon: "globe", color: "TL" },
  { pattern: /(caminh|escolh|decis|rumo|direc|estrada)/, icon: "route", color: "BL" },
  { pattern: /(justic|lei|direit|equilib|pes|compar)/, icon: "balanca", color: "PR" },
  { pattern: /(forca|poder|energ|impuls|choque|urg|fog)/, icon: "raio", color: "OR" },
  { pattern: /(pesquis|busc|encontr|descobr|analis|olh|ver|visao)/, icon: "mag", color: "BL" },
  { pattern: /(alegri|feliz|sorr|comemor|fest)/, icon: "feliz", color: "OR" },
  { pattern: /(trist|chor|medo|cans|estress)/, icon: "triste", color: "BL" },
  { pattern: /(naturez|arvor|cresc|ecolog|plant|verde)/, icon: "arvore", color: "G" },
  { pattern: /(desafi|montanh|super|topo|dificil)/, icon: "montanha", color: "TL" },
  { pattern: /(estrel|brilh|destaqu|vip|especial)/, icon: "star", color: "OR" },
];

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeColor(c: unknown, fallback: WhiteboardColor = "K"): WhiteboardColor {
  if (typeof c === "string" && VALID_COLORS.has(c as WhiteboardColor)) {
    return c as WhiteboardColor;
  }
  return fallback;
}

function cleanText(raw: unknown, maxLen = 80): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function sanitizeFillColor(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function normalizeStrokes(rawStrokes: unknown): number[][][] {
  if (!Array.isArray(rawStrokes)) return [];
  const out: number[][][] = [];
  for (const stroke of rawStrokes.slice(0, 12)) {
    if (!Array.isArray(stroke)) continue;
    const pts: number[][] = [];
    for (const pt of stroke.slice(0, 48)) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const x = Math.round(clampNum(pt[0], 40, 1040, 540));
      const y = Math.round(clampNum(pt[1], 140, 1520, 760));
      pts.push([x, y]);
    }
    if (pts.length >= 2) {
      out.push(pts);
    }
  }
  return out;
}

function normalizeHashtags(rawTags: unknown): string[] {
  const list = Array.isArray(rawTags)
    ? rawTags.filter((t): t is string => typeof t === "string")
    : [];
  const normalized = list
    .map((tag) =>
      tag
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/^#+/, "")
        .replace(/[^a-z0-9]/g, "")
    )
    .filter((tag) => tag.length >= 2 && tag.length <= 32);

  const unique = Array.from(new Set(normalized)).slice(0, 12);
  if (!unique.includes("shorts") && unique.length < 12) {
    unique.push("shorts");
  }
  return unique.map((t) => `#${t}`);
}

function normalizeKeywords(rawKeywords: unknown): string[] {
  const list = Array.isArray(rawKeywords)
    ? rawKeywords.filter((k): k is string => typeof k === "string")
    : [];
  const cleaned = list
    .map((k) =>
      k
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9áàâãéèêíïóôõöúçñ-]/gi, "")
    )
    .filter((k) => k.length >= 2 && k.length <= 28);
  return Array.from(new Set(cleaned)).slice(0, 20);
}

function normalizeForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function pickSemanticVisual(
  textSample: string,
  usedIcons: Set<string>,
  seedIdx: number
): { icon: string; color: WhiteboardColor } {
  const normalized = normalizeForMatch(textSample);
  for (const rule of KEYWORD_ICON_RULES) {
    if (rule.pattern.test(normalized) && !usedIcons.has(rule.icon)) {
      return { icon: rule.icon, color: rule.color };
    }
  }
  const fallbackPool: Array<{ icon: string; color: WhiteboardColor }> = [
    { icon: "bulb", color: "OR" },
    { icon: "chart", color: "G" },
    { icon: "foguete", color: "BL" },
    { icon: "alvo", color: "RD" },
    { icon: "star", color: "PR" },
    { icon: "chave", color: "TL" },
    { icon: "page", color: "BL" },
    { icon: "certo", color: "G" },
  ];
  for (let offset = 0; offset < fallbackPool.length; offset++) {
    const candidate = fallbackPool[(seedIdx + offset) % fallbackPool.length];
    if (!usedIcons.has(candidate.icon)) {
      return candidate;
    }
  }
  return fallbackPool[seedIdx % fallbackPool.length];
}

function pickContentPhrase(wordsSlice: WhiteboardWord[], fallbackLabel: string): {
  phrase: string;
  keyWord: string;
} {
  const cleanTokens = wordsSlice
    .map((w) => w.w.replace(/^[.,!?;:"'()]+|[.,!?;:"'()]+$/g, ""))
    .filter(Boolean);

  if (cleanTokens.length === 0) {
    const firstWord = fallbackLabel.split(/\s+/)[0] || fallbackLabel;
    return { phrase: fallbackLabel.slice(0, 26), keyWord: firstWord.slice(0, 20) };
  }

  // Pick up to 3 impactful words starting from the strongest content word
  let bestIdx = 0;
  for (let i = 0; i < cleanTokens.length; i++) {
    const norm = normalizeForMatch(cleanTokens[i]);
    if (!STOPWORDS.has(norm) && norm.length >= 4) {
      bestIdx = i;
      break;
    }
  }

  const snippet = cleanTokens.slice(bestIdx, bestIdx + 3);
  if (snippet.length === 0) {
    snippet.push(cleanTokens[0]);
  }
  const phrase = snippet.join(" ").slice(0, 28);
  const keyWord =
    snippet.find((w) => !STOPWORDS.has(normalizeForMatch(w)) && w.length >= 3) ||
    snippet[0];
  return { phrase, keyWord };
}

type RectBox = { x1: number; y1: number; x2: number; y2: number };

function getElementBounds(el: WhiteboardElement): RectBox {
  switch (el.kind) {
    case "text": {
      const approxW = Math.min(860, el.text.length * el.size * 0.56);
      const x1 = el.align === "l" ? el.x : el.x - approxW / 2;
      return { x1, y1: el.y - el.size, x2: x1 + approxW, y2: el.y + 24 };
    }
    case "icon":
      return { x1: el.x, y1: el.y, x2: el.x + el.size, y2: el.y + el.size };
    case "character":
      return {
        x1: el.x,
        y1: el.y,
        x2: el.x + el.size,
        y2: el.y + Math.round(el.size * 1.28),
      };
    case "coinDrop":
      return { x1: el.x, y1: el.y, x2: el.x + el.size, y2: el.y + el.size };
    case "box":
      return { x1: el.x, y1: el.y, x2: el.x + el.w, y2: el.y + el.h };
    case "row":
      return { x1: 86, y1: el.y - 72, x2: 994, y2: el.y + 72 };
    case "sticker":
      return { x1: el.x - 160, y1: el.y - 60, x2: el.x + 160, y2: el.y + 60 };
    case "ellipse":
      return {
        x1: el.cx - el.rx,
        y1: el.cy - el.ry,
        x2: el.cx + el.rx,
        y2: el.cy + el.ry,
      };
    case "underline":
      return { x1: el.x1, y1: el.y - 10, x2: el.x2, y2: el.y + 14 };
    case "arrow":
      return {
        x1: Math.min(el.x1, el.x2),
        y1: Math.min(el.y1, el.y2),
        x2: Math.max(el.x1, el.x2),
        y2: Math.max(el.y1, el.y2),
      };
    case "sparkle":
      return {
        x1: el.x - el.radius,
        y1: el.y - el.radius,
        x2: el.x + el.radius,
        y2: el.y + el.radius,
      };
    case "crossOut":
      return { x1: el.x1, y1: el.y1, x2: el.x2, y2: el.y2 };
    case "cursor":
      return { x1: el.x1 - 30, y1: el.y1 - 30, x2: el.x1 + 30, y2: el.y1 + 30 };
    case "path":
      return { x1: 200, y1: 400, x2: 880, y2: 1100 };
  }
}

function boxesOverlapArea(a: RectBox, b: RectBox): number {
  const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  return ox * oy;
}

const ENRICH_SLOTS = [
  { x: 165, y: 610, w: 220, h: 250 },
  { x: 655, y: 610, w: 220, h: 250 },
  { x: 420, y: 620, w: 220, h: 250 },
  { x: 170, y: 1020, w: 220, h: 250 },
  { x: 650, y: 1020, w: 220, h: 250 },
  { x: 420, y: 1040, w: 220, h: 250 },
  { x: 420, y: 310, w: 220, h: 220 },
];

function pickCleanSlot(elements: WhiteboardElement[], slotBias: number) {
  const existingBoxes = elements
    .filter((e) => e.kind !== "underline" && e.kind !== "sparkle" && e.kind !== "path")
    .map(getElementBounds);

  let bestSlot = ENRICH_SLOTS[slotBias % ENRICH_SLOTS.length];
  let bestOverlap = Infinity;

  for (let i = 0; i < ENRICH_SLOTS.length; i++) {
    const candidate = ENRICH_SLOTS[(slotBias + i) % ENRICH_SLOTS.length];
    const candBox: RectBox = {
      x1: candidate.x - 20,
      y1: candidate.y - 20,
      x2: candidate.x + candidate.w + 20,
      y2: candidate.y + candidate.h + 20,
    };
    const overlap = existingBoxes.reduce(
      (sum, b) => sum + boxesOverlapArea(candBox, b),
      0
    );
    if (overlap < bestOverlap) {
      bestOverlap = overlap;
      bestSlot = candidate;
      if (overlap === 0) break;
    }
  }

  return bestSlot;
}

function hasIllustrativeElement(elements: WhiteboardElement[]): boolean {
  return elements.some(
    (el) =>
      el.kind === "icon" ||
      el.kind === "character" ||
      el.kind === "coinDrop" ||
      el.kind === "row" ||
      el.kind === "path" ||
      el.kind === "ellipse"
  );
}

function getElementTimestamp(el: WhiteboardElement): number {
  return el.kind === "cursor" ? el.t0 : el.t;
}

function setElementTimestamp(el: WhiteboardElement, nextT: number) {
  const safeT = round2(Math.max(0, nextT));
  if (el.kind === "cursor") {
    const span = Math.max(0.3, el.t1 - el.t0);
    el.t0 = safeT;
    el.t1 = round2(safeT + span);
  } else {
    el.t = safeT;
  }
}

export function normalizeAndValidateScenePlan(
  rawInput: unknown,
  durationSeconds: number,
  spokenWords?: WhiteboardWord[]
): WhiteboardScenePlan {
  const safeDur = Math.max(2, round2(durationSeconds));
  const raw = (rawInput && typeof rawInput === "object"
    ? rawInput
    : {}) as Record<string, unknown>;

  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  if (rawScenes.length === 0) {
    throw new Error("A IA não devolveu nenhuma cena para o vídeo whiteboard.");
  }

  // Sort scenes by startTime and enforce strict increasing cut points
  const sortedRawScenes = rawScenes
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
    .map((s, idx) => ({
      raw: s,
      start: clampNum(s.startTime, 0, Math.max(0, safeDur - 0.8), idx * 3),
    }))
    .sort((a, b) => a.start - b.start);

  const scenes: WhiteboardScene[] = [];
  for (let i = 0; i < sortedRawScenes.length; i++) {
    const entry = sortedRawScenes[i];
    const prevStart = i === 0 ? 0 : scenes[i - 1].startTime;
    const minStart = i === 0 ? 0 : round2(prevStart + 1.0);
    const maxStart = round2(
      safeDur - Math.max(0.7, (sortedRawScenes.length - i) * 0.6)
    );
    if (i > 0 && minStart >= safeDur - 0.5) {
      break;
    }

    const startTime =
      i === 0
        ? 0
        : round2(
            Math.min(
              Math.max(entry.start, minStart),
              Math.max(minStart, maxStart)
            )
          );

    const rawNextStart =
      i < sortedRawScenes.length - 1 ? sortedRawScenes[i + 1].start : safeDur;
    const approxWindowEnd =
      i < sortedRawScenes.length - 1
        ? Math.max(startTime + 0.8, Math.min(safeDur - 0.2, rawNextStart - 0.2))
        : safeDur;

    const rawElements = Array.isArray(entry.raw.elements) ? entry.raw.elements : [];
    const elements: WhiteboardElement[] = [];
    let characterCount = 0;

    for (const elRaw of rawElements) {
      if (!elRaw || typeof elRaw !== "object") continue;
      const el = elRaw as Record<string, unknown>;
      const kind = typeof el.kind === "string" ? el.kind : "";
      const minT = i === 0 ? 0 : round2(startTime + 0.12);
      const maxT = round2(Math.max(minT, approxWindowEnd - 0.15));

      switch (kind) {
        case "text": {
          const text = cleanText(el.text, 72);
          if (!text) break;
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const d = round2(clampNum(el.d, 0.25, 2.5, 0.55));
          const x = Math.round(clampNum(el.x, 95, 985, 540));
          const y = Math.round(clampNum(el.y, 210, 1460, 420));
          const size = Math.round(clampNum(el.size, 48, 130, 72));
          const align = el.align === "l" ? "l" : undefined;
          const highlightWord = cleanText(el.highlightWord, 36);
          const circleWord = cleanText(el.circleWord, 36);
          elements.push({
            kind: "text",
            t,
            d,
            text,
            x,
            y,
            size,
            color: normalizeColor(el.color, "K"),
            ...(align ? { align } : {}),
            ...(highlightWord &&
            text.toLowerCase().includes(highlightWord.toLowerCase())
              ? { highlightWord }
              : {}),
            ...(circleWord && text.toLowerCase().includes(circleWord.toLowerCase())
              ? { circleWord }
              : {}),
          });
          break;
        }
        case "underline": {
          const t = round2(clampNum(el.t, minT, maxT, minT + 0.15));
          const d = round2(clampNum(el.d, 0.2, 1.5, 0.4));
          const x1 = Math.round(clampNum(el.x1, 90, 880, 200));
          const x2 = Math.round(
            clampNum(el.x2, x1 + 60, 990, Math.min(990, x1 + 480))
          );
          const y = Math.round(clampNum(el.y, 220, 1475, 460));
          elements.push({
            kind: "underline",
            t,
            d,
            x1,
            x2,
            y,
            color: normalizeColor(el.color, "BL"),
          });
          break;
        }
        case "icon": {
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const d = round2(clampNum(el.d, 0.25, 2.0, 0.6));
          const size = Math.round(clampNum(el.size, 110, 380, 220));
          const x = Math.round(
            clampNum(el.x, 90, 990 - Math.min(size, 240), 420)
          );
          const y = Math.round(
            clampNum(el.y, 210, 1480 - Math.min(size, 260), 560)
          );
          elements.push({
            kind: "icon",
            name: resolveWhiteboardIconName(el.name),
            t,
            d,
            x,
            y,
            size,
            color: normalizeColor(el.color, "BL"),
          });
          break;
        }
        case "character": {
          if (characterCount >= 2) break;
          const mood: WhiteboardCharacterMood = VALID_MOODS.has(
            el.mood as WhiteboardCharacterMood
          )
            ? (el.mood as WhiteboardCharacterMood)
            : "fw";
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const size = Math.round(clampNum(el.size, 150, 310, 230));
          const x = Math.round(
            clampNum(el.x, 90, 990 - Math.min(size, 220), 420)
          );
          const y = Math.round(
            clampNum(el.y, 240, 1460 - Math.round(size * 1.25), 560)
          );
          const who = sanitizeCharacterWho(el.who);
          elements.push({
            kind: "character",
            mood,
            t,
            x,
            y,
            size,
            ...(who ? { who } : {}),
          });
          characterCount += 1;
          break;
        }
        case "arrow": {
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const d = round2(clampNum(el.d, 0.2, 1.5, 0.45));
          const x1 = Math.round(clampNum(el.x1, 90, 990, 320));
          const y1 = Math.round(clampNum(el.y1, 220, 1460, 740));
          const x2 = Math.round(clampNum(el.x2, 90, 990, 680));
          const y2 = Math.round(clampNum(el.y2, 220, 1460, 740));
          elements.push({
            kind: "arrow",
            t,
            d,
            x1,
            y1,
            x2,
            y2,
            color: normalizeColor(el.color, "RD"),
          });
          break;
        }
        case "coinDrop": {
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const x = Math.round(clampNum(el.x, 120, 960, 540));
          const y = Math.round(clampNum(el.y, 220, 1300, 620));
          const size = Math.round(clampNum(el.size, 80, 220, 140));
          elements.push({ kind: "coinDrop", t, x, y, size });
          break;
        }
        case "sticker": {
          const text = cleanText(el.text, 24);
          if (!text) break;
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const x = Math.round(clampNum(el.x, 140, 940, 760));
          const y = Math.round(clampNum(el.y, 240, 1420, 480));
          const rot = round2(clampNum(el.rot, -0.35, 0.35, -0.1));
          elements.push({
            kind: "sticker",
            t,
            x,
            y,
            text,
            color: normalizeColor(el.color, "RD"),
            rot,
          });
          break;
        }
        case "sparkle": {
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const x = Math.round(clampNum(el.x, 110, 970, 540));
          const y = Math.round(clampNum(el.y, 220, 1440, 640));
          const radius = Math.round(clampNum(el.radius, 25, 110, 45));
          elements.push({ kind: "sparkle", t, x, y, radius });
          break;
        }
        case "cursor": {
          const t0 = round2(clampNum(el.t0, minT, maxT, minT));
          const t1 = round2(
            clampNum(el.t1, t0 + 0.3, Math.max(t0 + 0.5, approxWindowEnd), t0 + 1.0)
          );
          const x0 = Math.round(clampNum(el.x0, 90, 990, 820));
          const y0 = Math.round(clampNum(el.y0, 220, 1470, 1280));
          const x1 = Math.round(clampNum(el.x1, 90, 990, 620));
          const y1 = Math.round(clampNum(el.y1, 220, 1470, 900));
          elements.push({ kind: "cursor", t0, t1, x0, y0, x1, y1 });
          break;
        }
        case "row": {
          const label = cleanText(el.label, 42);
          if (!label) break;
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const y = Math.round(clampNum(el.y, 320, 1400, 640));
          const color = normalizeColor(
            el.color,
            WHITEBOARD_ACCENT_COLORS[elements.length % WHITEBOARD_ACCENT_COLORS.length]
          );
          elements.push({
            kind: "row",
            icon: resolveWhiteboardIconName(el.icon),
            y,
            t,
            label,
            color,
          });
          break;
        }
        case "box": {
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const d = round2(clampNum(el.d, 0.25, 1.5, 0.4));
          const w = Math.round(clampNum(el.w, 160, 860, 680));
          const h = Math.round(clampNum(el.h, 80, 420, 170));
          const x = Math.round(clampNum(el.x, 90, Math.max(90, 990 - w), 200));
          const y = Math.round(clampNum(el.y, 240, Math.max(240, 1460 - h), 760));
          const color = normalizeColor(el.color, "BL");
          const fill = sanitizeFillColor(el.fill);
          elements.push({
            kind: "box",
            t,
            d,
            x,
            y,
            w,
            h,
            color,
            pulse: Boolean(el.pulse),
            ...(fill ? { fill } : {}),
          });
          break;
        }
        case "crossOut": {
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const d = round2(clampNum(el.d, 0.2, 1.2, 0.4));
          const x1 = Math.round(clampNum(el.x1, 100, 900, 380));
          const y1 = Math.round(clampNum(el.y1, 240, 1380, 600));
          const x2 = Math.round(
            clampNum(el.x2, x1 + 40, 980, Math.min(980, x1 + 140))
          );
          const y2 = Math.round(
            clampNum(el.y2, y1 + 40, 1460, Math.min(1460, y1 + 140))
          );
          elements.push({
            kind: "crossOut",
            t,
            d,
            x1,
            y1,
            x2,
            y2,
            color: normalizeColor(el.color, "RD"),
          });
          break;
        }
        case "ellipse": {
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const d = round2(clampNum(el.d, 0.25, 1.5, 0.45));
          const cx = Math.round(clampNum(el.cx, 130, 950, 540));
          const cy = Math.round(clampNum(el.cy, 250, 1420, 760));
          const rx = Math.round(clampNum(el.rx, 20, 420, 180));
          const ry = Math.round(clampNum(el.ry, 20, 320, 110));
          const a0 = el.a0 != null ? round2(clampNum(el.a0, -6.5, 6.5, 0)) : undefined;
          const a1 = el.a1 != null ? round2(clampNum(el.a1, -6.5, 12.8, 6.4)) : undefined;
          const color = normalizeColor(el.color, "PR");
          const width = el.width != null ? Math.round(clampNum(el.width, 3, 12, 5)) : undefined;
          const fill = sanitizeFillColor(el.fill);
          elements.push({
            kind: "ellipse",
            t,
            d,
            cx,
            cy,
            rx,
            ry,
            ...(a0 !== undefined ? { a0 } : {}),
            ...(a1 !== undefined ? { a1 } : {}),
            color,
            ...(width !== undefined ? { width } : {}),
            ...(fill ? { fill } : {}),
            ...(el.pop ? { pop: true } : {}),
          });
          break;
        }
        case "path": {
          const strokes = normalizeStrokes(el.strokes);
          if (strokes.length === 0) break;
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const d = round2(clampNum(el.d, 0.25, 1.8, 0.55));
          const color = normalizeColor(el.color, "BL");
          const width = el.width != null ? Math.round(clampNum(el.width, 3, 12, 5)) : undefined;
          const fill = sanitizeFillColor(el.fill);
          elements.push({
            kind: "path",
            t,
            d,
            strokes,
            color,
            ...(width !== undefined ? { width } : {}),
            ...(fill ? { fill } : {}),
            ...(el.pop ? { pop: true } : {}),
          });
          break;
        }
      }
    }

    if (elements.length === 0) {
      elements.push({
        kind: "text",
        t: i === 0 ? 0 : round2(startTime + 0.14),
        d: 0.55,
        text: cleanText(entry.raw.label, 48) || `Cena ${i + 1}`,
        x: 540,
        y: 440,
        size: 84,
        color: "BL",
      });
    }

    scenes.push({
      id: `s${i}`,
      label: cleanText(entry.raw.label, 48) || `Cena ${i + 1}`,
      startTime,
      elements,
    });
  }

  // ===== ENHANCEMENT PASS: Instant Openings, Rich Colors, Illustration Sync & Anti-Gap =====
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const nextCut = i < scenes.length - 1 ? scenes[i + 1].startTime : safeDur;
    const winStart = i === 0 ? 0 : round2(scene.startTime + 0.12);
    const winEnd =
      i < scenes.length - 1
        ? Math.max(winStart + 0.5, round2(nextCut - 0.35))
        : Math.max(winStart + 0.5, round2(safeDur - 0.35));

    const sceneWords = Array.isArray(spokenWords)
      ? spokenWords.filter((w) => w.fim >= scene.startTime && w.ini <= nextCut)
      : [];

    const usedIcons = new Set(
      scene.elements
        .filter((e): e is Extract<WhiteboardElement, { kind: "icon" }> => e.kind === "icon")
        .map((e) => e.name)
    );

    // 1. Ensure Scene starts drawing IMMEDIATELY (0.0s for Scene 0, +0.12s for later scenes)
    const minItemT = Math.min(...scene.elements.map(getElementTimestamp));
    const maxAllowedStart = i === 0 ? 0.18 : round2(scene.startTime + 0.38);
    if (minItemT > maxAllowedStart) {
      const earliest = scene.elements.find(
        (e) => getElementTimestamp(e) === minItemT
      );
      if (earliest) {
        setElementTimestamp(earliest, i === 0 ? 0.04 : round2(scene.startTime + 0.12));
      }
    }

    // 2. Ensure every scene has at least one visual illustration (never plain text only)
    if (!hasIllustrativeElement(scene.elements)) {
      const sampleText =
        sceneWords.map((w) => w.w).join(" ") || scene.label;
      const sem = pickSemanticVisual(sampleText, usedIcons, i);
      usedIcons.add(sem.icon);
      const slot = pickCleanSlot(scene.elements, i);
      const tHook = i === 0 ? 0.02 : round2(scene.startTime + 0.15);
      scene.elements.unshift(
        {
          kind: "box",
          t: tHook,
          d: 0.38,
          x: slot.x - 18,
          y: slot.y - 18,
          w: 236,
          h: 236,
          color: sem.color,
          fill: COLOR_CARD_TINTS[sem.color],
        },
        {
          kind: "icon",
          name: sem.icon,
          t: round2(tHook + 0.08),
          d: 0.55,
          x: slot.x,
          y: slot.y,
          size: 200,
          color: sem.color,
        },
        {
          kind: "sparkle",
          t: round2(tHook + 0.5),
          x: slot.x + 195,
          y: slot.y + 16,
          radius: 42,
        }
      );
    }

    // 3. Ensure vivid color variety so drawings & the drawing pencil shift colors dynamically
    let colorCycleIdx = i;
    const coloredCount = scene.elements.filter(
      (el) => "color" in el && el.color && el.color !== "K"
    ).length;
    if (coloredCount <= 1) {
      for (const el of scene.elements) {
        if (
          el.kind === "underline" ||
          el.kind === "arrow" ||
          el.kind === "icon" ||
          el.kind === "box" ||
          el.kind === "ellipse" ||
          el.kind === "row"
        ) {
          if (!el.color || el.color === "K") {
            el.color =
              WHITEBOARD_ACCENT_COLORS[
                colorCycleIdx % WHITEBOARD_ACCENT_COLORS.length
              ];
            colorCycleIdx += 1;
          }
        }
      }
    }

    // 4. Anti-gap continuous word sync: whenever spoken words continue through a >2.1s visual gap,
    // weave in a matching semantic illustration + stylized callout synced to that exact speech moment!
    if (sceneWords.length > 0 && winEnd - winStart > 2.2) {
      let beatCount = 0;
      const maxInjectionsPerScene = 5;

      while (beatCount < maxInjectionsPerScene) {
        const timestamps = scene.elements
          .map(getElementTimestamp)
          .filter((t) => t >= winStart && t <= winEnd)
          .sort((a, b) => a - b);

        const anchors = [winStart, ...timestamps, winEnd];
        let foundGap: { a: number; b: number } | null = null;

        for (let g = 0; g < anchors.length - 1; g++) {
          if (anchors[g + 1] - anchors[g] > 2.25) {
            const wordsInside = sceneWords.filter(
              (w) => w.ini >= anchors[g] + 0.35 && w.ini <= anchors[g + 1] - 0.35
            );
            if (wordsInside.length > 0) {
              foundGap = { a: anchors[g], b: anchors[g + 1] };
              break;
            }
          }
        }

        if (!foundGap) break;

        const gapWords = sceneWords.filter(
          (w) => w.ini >= foundGap.a + 0.3 && w.ini <= foundGap.b - 0.3
        );
        if (gapWords.length === 0) break;

        const anchorWord = gapWords[Math.min(1, gapWords.length - 1)];
        const tInject = round2(
          Math.max(foundGap.a + 0.9, Math.min(foundGap.b - 0.55, anchorWord.ini))
        );
        const { phrase, keyWord } = pickContentPhrase(gapWords, scene.label);
        const sem = pickSemanticVisual(gapWords.map((w) => w.w).join(" "), usedIcons, i + beatCount);
        usedIcons.add(sem.icon);

        const slot = pickCleanSlot(scene.elements, i + beatCount + 1);
        const accentColor = sem.color;
        const altColor =
          WHITEBOARD_ACCENT_COLORS[
            (WHITEBOARD_ACCENT_COLORS.indexOf(accentColor) + 1) %
              WHITEBOARD_ACCENT_COLORS.length
          ];

        if (beatCount % 2 === 0) {
          // Visual icon inside soft-tinted hand-drawn frame + spoken keyword callout + underline
          scene.elements.push(
            {
              kind: "box",
              t: tInject,
              d: 0.35,
              x: slot.x - 14,
              y: slot.y - 14,
              w: 218,
              h: 218,
              color: accentColor,
              fill: COLOR_CARD_TINTS[accentColor],
            },
            {
              kind: "icon",
              name: sem.icon,
              t: round2(tInject + 0.08),
              d: 0.5,
              x: slot.x + 15,
              y: slot.y + 8,
              size: 160,
              color: accentColor,
            },
            {
              kind: "text",
              t: round2(tInject + 0.25),
              d: 0.45,
              text: phrase,
              x: slot.x + 95,
              y: Math.min(1445, slot.y + 245),
              size: 52,
              color: altColor,
              highlightWord: keyWord,
            }
          );
        } else {
          // Dynamic stylized badge/callout + hand-drawn underline + sparkle
          scene.elements.push(
            {
              kind: "icon",
              name: sem.icon,
              t: tInject,
              d: 0.48,
              x: slot.x + 15,
              y: slot.y + 10,
              size: 155,
              color: accentColor,
            },
            {
              kind: "text",
              t: round2(tInject + 0.18),
              d: 0.45,
              text: phrase,
              x: slot.x + 92,
              y: Math.min(1445, slot.y + 235),
              size: 54,
              color: "K",
              circleWord: keyWord,
            },
            {
              kind: "underline",
              t: round2(tInject + 0.45),
              d: 0.32,
              x1: Math.max(95, slot.x - 10),
              x2: Math.min(985, slot.x + 205),
              y: Math.min(1465, slot.y + 252),
              color: altColor,
            },
            {
              kind: "sparkle",
              t: round2(tInject + 0.55),
              x: Math.min(950, slot.x + 190),
              y: slot.y + 18,
              radius: 36,
            }
          );
        }

        beatCount += 1;
      }
    }

    // Clamp last items against next CUT so transition wipe is crystal clear
    if (i < scenes.length - 1) {
      const latestAllowedT = Math.max(
        scene.startTime + 0.1,
        round2(nextCut - 0.35)
      );
      for (const el of scene.elements) {
        if ("t" in el && el.t > latestAllowedT) {
          el.t = latestAllowedT;
        }
        if (el.kind === "cursor" && el.t1 > nextCut - 0.2) {
          el.t1 = round2(Math.max(el.t0 + 0.25, nextCut - 0.2));
        }
      }
    }
  }

  const rawTr = Array.isArray(raw.transitions) ? raw.transitions : [];
  const defaultCycle: WhiteboardTransition[] = ["w", "z", "p"];
  const transitions: WhiteboardTransition[] = [];
  for (let i = 0; i < Math.max(0, scenes.length - 1); i++) {
    const candidate = rawTr[i];
    if (
      typeof candidate === "string" &&
      VALID_TRANSITIONS.has(candidate as WhiteboardTransition)
    ) {
      transitions.push(candidate as WhiteboardTransition);
    } else {
      transitions.push(defaultCycle[i % defaultCycle.length]);
    }
  }

  const rawPost = (raw.post && typeof raw.post === "object"
    ? raw.post
    : {}) as Record<string, unknown>;
  const titulo =
    cleanText(rawPost.titulo, 70) ||
    cleanText(scenes[0]?.label, 70) ||
    "Vídeo Whiteboard explicativo";
  const descricao =
    (typeof rawPost.descricao === "string"
      ? rawPost.descricao
          .replace(/#\S+/g, "")
          .trim()
          .slice(0, 420)
      : "") ||
    "Assista até o final para conferir o passo a passo completo.\nSalve e compartilhe com quem precisa ver isso.";
  const hashtags = normalizeHashtags(rawPost.hashtags);

  return {
    scenes,
    transitions,
    keywords: normalizeKeywords(raw.keywords),
    post: {
      titulo,
      descricao,
      hashtags:
        hashtags.length > 0
          ? hashtags
          : ["#whiteboard", "#dicas", "#aprendizado", "#shorts"],
    },
  };
}

function escapeRegExpWord(w: string): string {
  return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeJsString(str: string): string {
  return JSON.stringify(str).replace(/<\/script/gi, "<\\/script");
}

export function compileWhiteboardScenesToJs(plan: WhiteboardScenePlan): string {
  if (!plan.scenes.length) {
    throw new Error("O plano de cenas precisa ter ao menos 1 cena.");
  }

  const cutTokens = plan.scenes.map((s, idx) =>
    idx === 0 ? "0" : String(round2(s.startTime))
  );
  cutTokens.push("DUR");

  const lines: string[] = [];
  lines.push(`const CUT=[${cutTokens.join(",")}];`);

  plan.scenes.forEach((scene, idx) => {
    const fnName = `s${idx}`;
    const body: string[] = [];

    scene.elements.forEach((el, elIdx) => {
      switch (el.kind) {
        case "text": {
          const needsVar = Boolean(el.highlightWord || el.circleWord);
          const varName = `t${elIdx}`;
          const prefix = needsVar ? `const ${varName}=` : "";
          const alignArg = el.align === "l" ? `,'l'` : "";
          const colorArg =
            el.color && (el.color !== "K" || alignArg) ? `,${el.color}` : "";
          body.push(
            `${prefix}T(${el.t},${el.d},${escapeJsString(el.text)},${el.x},${el.y},${el.size}${colorArg}${alignArg});`
          );

          if (el.highlightWord) {
            const lowerText = el.text.toLowerCase();
            const lowerWord = el.highlightWord.toLowerCase();
            const pos = lowerText.indexOf(lowerWord);
            if (pos >= 0) {
              const beforeStr = el.text.slice(0, pos);
              const matchedWord = el.text.slice(pos, pos + el.highlightWord.length);
              body.push(
                `HLw(${round2(el.t + el.d * 0.65)},0.35,${varName},${escapeJsString(
                  beforeStr
                )},${escapeJsString(matchedWord)});`
              );
            }
          }
          if (el.circleWord) {
            const lowerText = el.text.toLowerCase();
            const lowerWord = el.circleWord.toLowerCase();
            const pos = lowerText.indexOf(lowerWord);
            if (pos >= 0) {
              const beforeStr = el.text.slice(0, pos);
              const matchedWord = el.text.slice(pos, pos + el.circleWord.length);
              body.push(
                `CIw(${round2(el.t + el.d * 0.7)},0.35,${varName},${escapeJsString(
                  beforeStr
                )},${escapeJsString(matchedWord)});`
              );
            }
          }
          break;
        }
        case "underline": {
          body.push(
            `UL(${el.t},${el.d},${el.x1},${el.x2},${el.y},${el.color ?? "BL"});`
          );
          break;
        }
        case "icon": {
          body.push(
            `I(${escapeJsString(resolveWhiteboardIconName(el.name))},${el.t},${el.d},${el.x},${el.y},${el.size},${el.color ?? "BL"});`
          );
          break;
        }
        case "character": {
          const whoArg = el.who ? `,${escapeJsString(el.who)}` : "";
          body.push(
            `M(${escapeJsString(el.mood)},${el.t},${el.x},${el.y},${el.size}${whoArg});`
          );
          break;
        }
        case "arrow": {
          body.push(
            `P(${el.t},${el.d},AR(${el.x1},${el.y1},${el.x2},${el.y2}),${el.color ?? "RD"});`
          );
          break;
        }
        case "coinDrop": {
          body.push(`D(${el.t},${el.x},${el.y},${el.size});`);
          break;
        }
        case "sticker": {
          body.push(
            `ST(${el.t},${el.x},${el.y},${escapeJsString(el.text)},${el.color ?? "RD"},${el.rot ?? -0.1});`
          );
          break;
        }
        case "sparkle": {
          body.push(`SP(${el.t},${el.x},${el.y},${el.radius});`);
          break;
        }
        case "cursor": {
          body.push(
            `CU(${el.t0},${el.t1},${el.x0},${el.y0},${el.x1},${el.y1});`
          );
          break;
        }
        case "row": {
          const colorArg = el.color ? `,${el.color}` : "";
          body.push(
            `ROW(${escapeJsString(resolveWhiteboardIconName(el.icon))},${el.y},${el.t},${escapeJsString(el.label)}${colorArg});`
          );
          break;
        }
        case "box": {
          const bgArg = el.fill ? `,${escapeJsString(el.fill)}` : "";
          const popArg = bgArg ? ",1" : "";
          body.push(
            `P(${el.t},${el.d},[R(${el.x},${el.y},${el.w},${el.h})],${el.color ?? "BL"},6${popArg}${bgArg});`
          );
          if (el.pulse) {
            body.push(
              `const b${elIdx}=cur[cur.length-1];b${elIdx}.cx=${Math.round(
                el.x + el.w / 2
              )};b${elIdx}.cy=${Math.round(el.y + el.h / 2)};b${elIdx}.an='pulse';`
            );
          }
          break;
        }
        case "crossOut": {
          body.push(
            `P(${el.t},${el.d},[[[${el.x1},${el.y1}],[${el.x2},${el.y2}]],[[${el.x2},${el.y1}],[${el.x1},${el.y2}]]],${el.color ?? "RD"},10);`
          );
          break;
        }
        case "ellipse": {
          const a0 = el.a0 ?? 0;
          const a1 = el.a1 ?? 6.4;
          const pop = el.pop || el.fill ? 1 : 0;
          const bgArg = el.fill ? `,${escapeJsString(el.fill)}` : "";
          body.push(
            `P(${el.t},${el.d},[E(${el.cx},${el.cy},${el.rx},${el.ry},${a0},${a1})],${el.color ?? "PR"},${el.width ?? 5},${pop}${bgArg});`
          );
          break;
        }
        case "path": {
          const pop = el.pop || el.fill ? 1 : 0;
          const bgArg = el.fill ? `,${escapeJsString(el.fill)}` : "";
          body.push(
            `P(${el.t},${el.d},${JSON.stringify(el.strokes)},${el.color ?? "BL"},${el.width ?? 5},${pop}${bgArg});`
          );
          break;
        }
      }
    });

    lines.push(`function ${fnName}(){${body.join("")}}`);
  });

  const trList = plan.transitions.slice(0, Math.max(0, plan.scenes.length - 1));
  while (trList.length < Math.max(0, plan.scenes.length - 1)) {
    trList.push(["w", "z", "p"][trList.length % 3] as WhiteboardTransition);
  }
  lines.push(`const TR=${JSON.stringify(trList)};`);

  if (plan.keywords.length > 0) {
    const pattern = plan.keywords.map(escapeRegExpWord).join("|");
    lines.push(`const KW=new RegExp("^(${pattern})[.,?!]*$","i");`);
  } else {
    lines.push(`const KW=/$^/;`);
  }

  const fnNames = plan.scenes.map((_, idx) => `s${idx}`).join(",");
  lines.push(`const SCN=[${fnNames}];`);

  return lines.join("\n");
}
