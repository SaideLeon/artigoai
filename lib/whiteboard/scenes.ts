import {
  resolveWhiteboardIconName,
  sanitizeCharacterWho,
  type WhiteboardCharacterMood,
  type WhiteboardColor,
  type WhiteboardTransition,
} from "@/lib/whiteboard/catalog";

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

const VALID_COLORS = new Set<WhiteboardColor>(["K", "BL", "RD", "G"]);
const VALID_MOODS = new Set<WhiteboardCharacterMood>(["fw", "ft", "fi", "fm", "fs"]);
const VALID_TRANSITIONS = new Set<WhiteboardTransition>(["w", "z", "p"]);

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

export function normalizeAndValidateScenePlan(
  rawInput: unknown,
  durationSeconds: number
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
    const maxStart = round2(safeDur - Math.max(0.7, (sortedRawScenes.length - i) * 0.6));
    if (i > 0 && minStart >= safeDur - 0.5) {
      break;
    }

    const startTime =
      i === 0 ? 0 : round2(Math.min(Math.max(entry.start, minStart), Math.max(minStart, maxStart)));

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
      const minT = i === 0 ? 0 : round2(startTime + 0.25);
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
            ...(highlightWord && text.toLowerCase().includes(highlightWord.toLowerCase())
              ? { highlightWord }
              : {}),
            ...(circleWord && text.toLowerCase().includes(circleWord.toLowerCase())
              ? { circleWord }
              : {}),
          });
          break;
        }
        case "underline": {
          const t = round2(clampNum(el.t, minT, maxT, minT + 0.2));
          const d = round2(clampNum(el.d, 0.2, 1.5, 0.4));
          const x1 = Math.round(clampNum(el.x1, 90, 880, 200));
          const x2 = Math.round(clampNum(el.x2, x1 + 60, 990, Math.min(990, x1 + 480)));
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
          const d = round2(clampNum(el.d, 0.25, 2.0, 0.65));
          const size = Math.round(clampNum(el.size, 110, 380, 220));
          const x = Math.round(clampNum(el.x, 90, 990 - Math.min(size, 240), 420));
          const y = Math.round(clampNum(el.y, 210, 1480 - Math.min(size, 260), 560));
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
          if (characterCount >= 2) break; // Enforces max 2 characters per scene
          const mood: WhiteboardCharacterMood = VALID_MOODS.has(
            el.mood as WhiteboardCharacterMood
          )
            ? (el.mood as WhiteboardCharacterMood)
            : "fw";
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const size = Math.round(clampNum(el.size, 150, 310, 230));
          const x = Math.round(clampNum(el.x, 90, 990 - Math.min(size, 220), 420));
          const y = Math.round(clampNum(el.y, 240, 1460 - Math.round(size * 1.25), 560));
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
          const t1 = round2(clampNum(el.t1, t0 + 0.3, Math.max(t0 + 0.5, approxWindowEnd), t0 + 1.0));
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
          elements.push({
            kind: "row",
            icon: resolveWhiteboardIconName(el.icon),
            y,
            t,
            label,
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
          elements.push({
            kind: "box",
            t,
            d,
            x,
            y,
            w,
            h,
            color: normalizeColor(el.color, "K"),
            pulse: Boolean(el.pulse),
          });
          break;
        }
        case "crossOut": {
          const t = round2(clampNum(el.t, minT, maxT, minT));
          const d = round2(clampNum(el.d, 0.2, 1.2, 0.4));
          const x1 = Math.round(clampNum(el.x1, 100, 900, 380));
          const y1 = Math.round(clampNum(el.y1, 240, 1380, 600));
          const x2 = Math.round(clampNum(el.x2, x1 + 40, 980, Math.min(980, x1 + 140)));
          const y2 = Math.round(clampNum(el.y2, y1 + 40, 1460, Math.min(1460, y1 + 140)));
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
      }
    }

    if (elements.length === 0) {
      elements.push({
        kind: "text",
        t: i === 0 ? 0.1 : round2(startTime + 0.3),
        d: 0.6,
        text: cleanText(entry.raw.label, 48) || `Cena ${i + 1}`,
        x: 540,
        y: 620,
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

  // Clamp last items against each subsequent CUT so transition wipe is clean
  for (let i = 0; i < scenes.length - 1; i++) {
    const nextCut = scenes[i + 1].startTime;
    const latestAllowedT = Math.max(scenes[i].startTime + 0.1, round2(nextCut - 0.35));
    for (const el of scenes[i].elements) {
      if ("t" in el && el.t > latestAllowedT) {
        el.t = latestAllowedT;
      }
      if (el.kind === "cursor" && el.t1 > nextCut - 0.2) {
        el.t1 = round2(Math.max(el.t0 + 0.25, nextCut - 0.2));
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
                `HLw(${round2(el.t + el.d * 0.75)},0.35,${varName},${escapeJsString(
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
                `CIw(${round2(el.t + el.d * 0.8)},0.35,${varName},${escapeJsString(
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
          body.push(
            `ROW(${escapeJsString(resolveWhiteboardIconName(el.icon))},${el.y},${el.t},${escapeJsString(el.label)});`
          );
          break;
        }
        case "box": {
          body.push(
            `P(${el.t},${el.d},[R(${el.x},${el.y},${el.w},${el.h})],${el.color ?? "K"},6);`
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
