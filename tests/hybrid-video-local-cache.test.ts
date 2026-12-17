import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import {
  HYBRID_VIDEO_CACHE_TTL_MS,
  invalidateHybridVideoCache,
  readHybridVideoCache,
  writeHybridVideoCache,
} from "../lib/hybrid/local-cache";

const originalWindow = globalThis.window;

function installMemoryStorage() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  } as Storage;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: storage },
  });
  return storage;
}

afterEach(() => {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: originalWindow,
  });
});

describe("Cache local temporário do Ohóna Video", () => {
  test("guarda e recupera dados antes de completar 30 minutos", () => {
    installMemoryStorage();
    const savedAt = 1_000_000;
    const value = { images: [{ scene_id: "scene-1", url: "https://example.test/image.jpg" }] };

    assert.equal(writeHybridVideoCache("images", "video-1", value, savedAt), true);
    assert.deepEqual(readHybridVideoCache("images", "video-1", savedAt + HYBRID_VIDEO_CACHE_TTL_MS - 1), value);
  });

  test("expira automaticamente aos 30 minutos", () => {
    installMemoryStorage();
    const savedAt = 1_000_000;
    writeHybridVideoCache("images", "video-2", { images: [] }, savedAt);

    assert.equal(readHybridVideoCache("images", "video-2", savedAt + HYBRID_VIDEO_CACHE_TTL_MS), null);
  });

  test("remove a entrada quando é invalidada", () => {
    installMemoryStorage();
    writeHybridVideoCache("images", "video-3", { images: [] }, 1_000_000);
    invalidateHybridVideoCache("images", "video-3");

    assert.equal(readHybridVideoCache("images", "video-3", 1_000_001), null);
  });

  test("não guarda payloads que excedem o limite do localStorage", () => {
    installMemoryStorage();
    assert.equal(writeHybridVideoCache("images", "video-4", "x".repeat(1_800_001)), false);
  });
});
