import {
  WHITEBOARD_TEMPLATE_HTML,
  WHITEBOARD_TRILHAS_LIB_JS,
} from "@/lib/whiteboard/assets";
import { clampWordsToDuration, type WhiteboardWord } from "@/lib/whiteboard/srt";

export type BuildWhiteboardPlayerHtmlInput = {
  title: string;
  slug?: string;
  durationSeconds: number;
  words: WhiteboardWord[];
  audioBase64: string;
  scenesCode: string;
  trackNumber: number;
  theme?: "light" | "dark";
  showCaptions?: boolean;
};

function escapeHtmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 64) || "video-whiteboard"
  );
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/<\/script/gi, "<\\/script");
}

export function buildWhiteboardPlayerHtml(
  input: BuildWhiteboardPlayerHtmlInput
): string {
  const safeDur = Math.max(
    1,
    Math.round(Math.max(1, Number(input.durationSeconds) || 1) * 1000) / 1000
  );
  const track = Math.max(0, Math.min(10, Math.round(Number(input.trackNumber) || 0)));
  const slug = safeSlug(input.slug || input.title || "video-whiteboard");
  const cleanTitle = (input.title || "Vídeo Whiteboard").trim().slice(0, 120);
  const clampedWords = clampWordsToDuration(input.words, safeDur);
  const safeAudioB64 = input.audioBase64.replace(/[^A-Za-z0-9+/=]/g, "");
  const theme = input.theme === "dark" ? "dark" : "light";

  let html = WHITEBOARD_TEMPLATE_HTML;
  html = html.replace("__THEME__", theme);
  html = html.replace("__TITLE__", escapeHtmlText(cleanTitle));
  html = html.replace("__DUR__", String(safeDur));
  html = html.replace("__PAL__", safeJsonForScript(clampedWords));
  html = html.replace("__AUD__", safeAudioB64);
  html = html.replace("/*__SCENES__*/", input.scenesCode);
  html = html.replace("/*__TRILHAS__*/", WHITEBOARD_TRILHAS_LIB_JS);
  html = html.replace("__TRACK__", String(track));
  html = html.replace("__EXPORT_SLUG__", safeJsonForScript(slug));
  html = html.replace("__SRT_FILENAME__", safeJsonForScript(`${slug}-legendas.srt`));
  html = html.replace("__CAPTIONS_ENABLED__", input.showCaptions === false ? "false" : "true");

  return html;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}
