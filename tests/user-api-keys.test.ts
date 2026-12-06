import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { decrypt, encrypt } from "@/lib/crypto";
import {
  assertSafeProviderBaseUrl,
  pickUserAudioProvider,
  pickUserImageProvider,
  pickUserResearchProvider,
  pickUserTextProvider,
  type UserRuntimeApiKeys,
} from "@/lib/user-api-keys";
import {
  USER_API_PROVIDER_CATALOG,
  USER_API_PROVIDER_IDS,
  isValidPreferredImageProvider,
  isValidPreferredTextProvider,
  isValidUserApiProviderId,
  maskApiKey,
  sanitizeModelOverride,
} from "@/lib/user-api-keys-catalog";

describe("Chaves de API Próprias do Utilizador (Opcional · BYOK)", () => {
  test("catálogo inclui Gemini, Claude, OpenAI, NVIDIA, OpenRouter, Groq e Custom", () => {
    assert.deepEqual([...USER_API_PROVIDER_IDS], [
      "gemini",
      "anthropic",
      "openai",
      "nvidia",
      "openrouter",
      "groq",
      "custom",
    ]);
    assert.equal(USER_API_PROVIDER_CATALOG.length, 7);

    assert.equal(isValidUserApiProviderId("gemini"), true);
    assert.equal(isValidUserApiProviderId("anthropic"), true);
    assert.equal(isValidUserApiProviderId("openai"), true);
    assert.equal(isValidUserApiProviderId("nvidia"), true);
    assert.equal(isValidUserApiProviderId("openrouter"), true);
    assert.equal(isValidUserApiProviderId("groq"), true);
    assert.equal(isValidUserApiProviderId("custom"), true);
    assert.equal(isValidUserApiProviderId("invalid"), false);

    assert.equal(isValidPreferredTextProvider("auto"), true);
    assert.equal(isValidPreferredTextProvider("anthropic"), true);
    assert.equal(isValidPreferredTextProvider("unknown"), false);

    assert.equal(isValidPreferredImageProvider("auto"), true);
    assert.equal(isValidPreferredImageProvider("nvidia"), true);
    assert.equal(isValidPreferredImageProvider("openai"), true);
    assert.equal(isValidPreferredImageProvider("gemini"), false);
  });

  test("maskApiKey e sanitizeModelOverride ocultam segredos e sanitizam modelos", () => {
    assert.equal(maskApiKey(""), "");
    assert.equal(maskApiKey("sk-short"), "sk••••");
    assert.equal(maskApiKey("AIzaSyAbcDefGhiJkl123456"), "AIza••••3456");

    assert.equal(
      sanitizeModelOverride("  claude-sonnet-4-5\n "),
      "claude-sonnet-4-5"
    );
    assert.equal(
      sanitizeModelOverride("openai/gpt-4o-mini"),
      "openai/gpt-4o-mini"
    );
    assert.equal(sanitizeModelOverride("invalid model with spaces"), null);
    assert.equal(sanitizeModelOverride(""), null);
  });

  test("assertSafeProviderBaseUrl bloqueia HTTP, SSRF privado, localhost, metadata e credenciais", async () => {
    const blocked = [
      "http://api.openai.com/v1",
      "https://user:pass@api.openai.com/v1",
      "https://localhost/v1",
      "https://127.0.0.1/v1",
      "https://169.254.169.254/latest",
      "https://10.0.0.1/v1",
      "https://192.168.1.1/v1",
      "https://172.16.0.1/v1",
      "https://[::1]/v1",
      "https://gateway.local/v1",
      "https://metadata.google.internal/v1",
    ];

    for (const url of blocked) {
      await assert.rejects(
        () => assertSafeProviderBaseUrl(url),
        /HTTPS|permitid|credenciais/i,
        `Deveria bloquear ${url}`
      );
    }

    const validIpEndpoint = await assertSafeProviderBaseUrl(
      "https://1.1.1.1/v1/"
    );
    assert.equal(validIpEndpoint, "https://1.1.1.1/v1");
  });

  test("encrypt e decrypt protegem a chave de API com AES-256-GCM", () => {
    const prev = process.env.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY = "a".repeat(64);
    try {
      const secret = "sk-or-v1-test-secret-key-987654321";
      const cipher = encrypt(secret);
      assert.notEqual(cipher, secret);
      assert.equal(cipher.includes(secret), false);
      assert.equal(decrypt(cipher), secret);
    } finally {
      if (prev !== undefined) {
        process.env.TOKEN_ENCRYPTION_KEY = prev;
      } else {
        delete process.env.TOKEN_ENCRYPTION_KEY;
      }
    }
  });

  test("pickUser* respeitam preferências e fallback automático entre provedores", () => {
    const runtime: UserRuntimeApiKeys = {
      userId: "user-test-1",
      preferences: {
        useCustomKeys: true,
        preferredTextProvider: "anthropic",
        preferredImageProvider: "openai",
      },
      activeProviders: {
        gemini: { provider: "gemini", apiKey: "gem-key", model: "gemini-2.5-flash", baseUrl: "" },
        anthropic: { provider: "anthropic", apiKey: "ant-key", model: "claude-sonnet-4-5", baseUrl: "" },
        openai: { provider: "openai", apiKey: "oa-key", model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1" },
        nvidia: { provider: "nvidia", apiKey: "nv-key", model: "meta/llama-3.3-70b-instruct", baseUrl: "https://integrate.api.nvidia.com/v1" },
      },
    };

    assert.equal(pickUserTextProvider(runtime)?.provider, "anthropic");
    assert.equal(pickUserImageProvider(runtime)?.provider, "openai");
    assert.equal(pickUserResearchProvider(runtime)?.provider, "anthropic");
    assert.equal(pickUserAudioProvider(runtime)?.provider, "openai");

    const autoRuntime: UserRuntimeApiKeys = {
      userId: "user-test-2",
      preferences: {
        useCustomKeys: true,
        preferredTextProvider: "auto",
        preferredImageProvider: "auto",
      },
      activeProviders: {
        openrouter: { provider: "openrouter", apiKey: "or-key", model: "openai/gpt-4o-mini", baseUrl: "https://openrouter.ai/api/v1" },
        nvidia: { provider: "nvidia", apiKey: "nv-key", model: "meta/llama-3.3-70b-instruct", baseUrl: "https://integrate.api.nvidia.com/v1" },
        groq: { provider: "groq", apiKey: "gq-key", model: "openai/gpt-oss-120b", baseUrl: "https://api.groq.com/openai/v1" },
      },
    };

    assert.equal(pickUserTextProvider(autoRuntime)?.provider, "openrouter");
    assert.equal(pickUserImageProvider(autoRuntime)?.provider, "nvidia");
    assert.equal(pickUserResearchProvider(autoRuntime)?.provider, "groq");
    assert.equal(pickUserAudioProvider(autoRuntime)?.provider, "groq");
    assert.equal(pickUserTextProvider(null), null);
  });

  test("migração SQL protege user_api_keys e user_api_key_preferences com RLS e zero policies públicas", () => {
    const sql = readFileSync(
      path.join(process.cwd(), "supabase", "23_user_api_keys.sql"),
      "utf8"
    );
    const schemaIdx = readFileSync(
      path.join(process.cwd(), "supabase", "schema.sql"),
      "utf8"
    );

    assert.ok(sql.includes("create table if not exists public.user_api_keys"));
    assert.ok(
      sql.includes("create table if not exists public.user_api_key_preferences")
    );
    assert.ok(sql.includes("api_key_enc text not null"));
    assert.ok(sql.includes("unique (user_id, provider)"));
    assert.ok(
      sql.includes("alter table public.user_api_keys enable row level security")
    );
    assert.ok(
      sql.includes(
        "alter table public.user_api_key_preferences enable row level security"
      )
    );
    assert.equal(/create policy/i.test(sql), false);
    assert.ok(schemaIdx.includes("23_user_api_keys.sql"));
  });

  test("rotas API e UI de definições garantem autenticação, CSRF, mascaramento e integração nos geradores", () => {
    const routeSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "user-api-keys", "route.ts"),
      "utf8"
    );
    const testRouteSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "user-api-keys", "test", "route.ts"),
      "utf8"
    );
    const panelSrc = readFileSync(
      path.join(process.cwd(), "components", "UserApiKeysSettingsPanel.tsx"),
      "utf8"
    );
    const librarySrc = readFileSync(
      path.join(process.cwd(), "components", "LibraryViews.tsx"),
      "utf8"
    );
    const studioSrc = readFileSync(
      path.join(process.cwd(), "components", "ArticleStudioApp.tsx"),
      "utf8"
    );

    assert.ok(routeSrc.includes("getAuthenticatedServerUser"));
    assert.ok(routeSrc.includes("isSameOriginRequest"));
    assert.ok(routeSrc.includes('"Cache-Control": "no-store"'));
    assert.equal(routeSrc.includes("api_key_enc"), false);

    assert.ok(testRouteSrc.includes("getAuthenticatedServerUser"));
    assert.ok(testRouteSrc.includes("isSameOriginRequest"));
    assert.ok(testRouteSrc.includes("testProviderApiKeyConnection"));

    assert.ok(panelSrc.includes("/api/user-api-keys"));
    assert.ok(panelSrc.includes("/api/user-api-keys/test"));
    assert.ok(panelSrc.includes("USER_API_PROVIDER_CATALOG"));

    assert.ok(librarySrc.includes("UserApiKeysSettingsPanel"));
    assert.ok(studioSrc.includes("authenticated={Boolean(user)}"));

    const generationRoutes = [
      "app/api/suggest/route.ts",
      "app/api/outline/route.ts",
      "app/api/section/route.ts",
      "app/api/image/route.ts",
      "app/api/narrate-organize/route.ts",
      "app/api/research/route.ts",
      "app/api/transcribe/route.ts",
      "app/api/sitemap-topics/route.ts",
    ];
    for (const relPath of generationRoutes) {
      const src = readFileSync(path.join(process.cwd(), relPath), "utf8");
      assert.ok(
        src.includes("resolveUserRuntimeKeysForRequest"),
        `${relPath} deve resolver chaves opcionais do utilizador`
      );
    }
  });
});
