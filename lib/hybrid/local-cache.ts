/**
 * Cache local, temporária, dos metadados recuperados do Supabase para o Ohóna Video.
 * Nunca armazena áudio ou binários: apenas JSON (metadados, cenas e URLs).
 */
export const HYBRID_VIDEO_CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_PREFIX = "hybrid-video:cache:v1:";
const MAX_CACHE_ENTRY_CHARS = 1_800_000;

type CacheEnvelope<T> = {
  version: 1;
  savedAt: number;
  expiresAt: number;
  value: T;
};

export type HybridVideoCacheKind = "project" | "images";

function cacheKey(kind: HybridVideoCacheKind, id: string): string {
  return CACHE_PREFIX + kind + ":" + encodeURIComponent(id);
}

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Devolve apenas entradas válidas e ainda dentro dos 30 minutos. */
export function readHybridVideoCache<T>(
  kind: HybridVideoCacheKind,
  id: string,
  now = Date.now()
): T | null {
  if (!id) return null;
  const storage = getStorage();
  if (!storage) return null;
  const key = cacheKey(kind, id);

  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const entry = JSON.parse(raw) as Partial<CacheEnvelope<T>>;
    const valid =
      entry.version === 1 &&
      typeof entry.savedAt === "number" &&
      typeof entry.expiresAt === "number" &&
      entry.expiresAt > now &&
      entry.expiresAt - entry.savedAt <= HYBRID_VIDEO_CACHE_TTL_MS &&
      Object.prototype.hasOwnProperty.call(entry, "value");

    if (!valid) {
      storage.removeItem(key);
      return null;
    }
    return entry.value as T;
  } catch {
    try { storage.removeItem(key); } catch {}
    return null;
  }
}

/** Guarda JSON por exatamente 30 minutos; quota/privacidade do browser são opcionais. */
export function writeHybridVideoCache<T>(
  kind: HybridVideoCacheKind,
  id: string,
  value: T,
  now = Date.now()
): boolean {
  if (!id) return false;
  const storage = getStorage();
  if (!storage) return false;

  try {
    const raw = JSON.stringify({
      version: 1,
      savedAt: now,
      expiresAt: now + HYBRID_VIDEO_CACHE_TTL_MS,
      value,
    } satisfies CacheEnvelope<T>);
    // Evita ocupar demasiado espaço no localStorage; em caso de payload grande,
    // a aplicação continua normalmente e consulta o Supabase na próxima abertura.
    if (raw.length > MAX_CACHE_ENTRY_CHARS) return false;
    storage.setItem(cacheKey(kind, id), raw);
    return true;
  } catch {
    return false;
  }
}

export function invalidateHybridVideoCache(
  kind: HybridVideoCacheKind,
  id: string
): void {
  if (!id) return;
  const storage = getStorage();
  if (!storage) return;
  try { storage.removeItem(cacheKey(kind, id)); } catch {}
}

export function invalidateAllHybridVideoCache(id: string): void {
  invalidateHybridVideoCache("project", id);
  invalidateHybridVideoCache("images", id);
}
