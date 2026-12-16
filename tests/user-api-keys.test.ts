import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { decrypt, encrypt } from "@/lib/crypto";
import {
  assertSafeProviderBaseUrl,
  pickUserAudioProvider,
  pickUserGeminiTtsCredential,
  pickUserImageProvider,
  pickUserResearchProvider,
  pickUserTextProvider,
  pickUserTtsCredential,
  type UserRuntimeApiKeys,
} from "@/lib/user-api-keys";
import {
  GEMINI_MODEL_CATALOG,
  OPENAI_MODEL_CATALOG,
  USER_API_PROVIDER_CATALOG,
  USER_API_PROVIDER_IDS,
  isValidPreferredAudioProvider,
  isValidPreferredImageProvider,
  isValidPreferredTextProvider,
  isValidUserApiProviderId,
  maskApiKey,
  sanitizeModelOverride,
} from "@/lib/user-api-keys-catalog";

describe("Chaves de API Próprias do Utilizador (Opcional · BYOK)", () => {
  test("catálogo inclui Gemini (com modelos 4/3/Nano Banana/TTS/Transcribe), Claude, OpenAI, NVIDIA, OpenRouter, Groq e Custom", () => {
    assert.deepEqual([...USER_API_PROVIDER_IDS], [
      "gemini",
      "anthropic",
      "openai",
      "nvidia",
      "openrouter",
      "groq",
      "replicate",
      "custom",
    ]);
    assert.equal(USER_API_PROVIDER_CATALOG.length, 8);

    assert.equal(isValidUserApiProviderId("gemini"), true);
    assert.equal(isValidUserApiProviderId("anthropic"), true);
    assert.equal(isValidUserApiProviderId("openai"), true);
    assert.equal(isValidUserApiProviderId("nvidia"), true);
    assert.equal(isValidUserApiProviderId("openrouter"), true);
    assert.equal(isValidUserApiProviderId("groq"), true);
    assert.equal(isValidUserApiProviderId("replicate"), true);
    assert.equal(isValidUserApiProviderId("custom"), true);
    assert.equal(isValidUserApiProviderId("invalid"), false);

    assert.equal(isValidPreferredTextProvider("auto"), true);
    assert.equal(isValidPreferredTextProvider("anthropic"), true);
    assert.equal(isValidPreferredTextProvider("gemini"), true);
    assert.equal(isValidPreferredTextProvider("unknown"), false);

    assert.equal(isValidPreferredImageProvider("auto"), true);
    assert.equal(isValidPreferredImageProvider("system"), true);
    assert.equal(isValidPreferredImageProvider("gemini"), true);
    assert.equal(isValidPreferredImageProvider("nvidia"), true);
    assert.equal(isValidPreferredImageProvider("openai"), true);
    assert.equal(isValidPreferredImageProvider("replicate"), true);
    assert.equal(isValidPreferredImageProvider("groq"), false);

    assert.equal(isValidPreferredAudioProvider("auto"), true);
    assert.equal(isValidPreferredAudioProvider("system"), true);
    assert.equal(isValidPreferredAudioProvider("gemini"), true);
    assert.equal(isValidPreferredAudioProvider("groq"), true);
    assert.equal(isValidPreferredAudioProvider("openai"), true);
    assert.equal(isValidPreferredAudioProvider("nvidia"), false);

    const catalogIds = new Set(GEMINI_MODEL_CATALOG.map((m) => m.id));
    assert.ok(catalogIds.has("gemini-4-hydrogen"));
    assert.ok(catalogIds.has("gemini-4-carbon"));
    assert.ok(catalogIds.has("gemini-3.5-flash-lite"));
    assert.ok(catalogIds.has("gemini-3.1-flash-lite-image"));
    assert.ok(catalogIds.has("gemini-nano-banana-3"));
    assert.ok(catalogIds.has("gemini-3.8-flash-lite-tts"));
    assert.ok(catalogIds.has("gemini-3.5-transcribe"));

    const openAiIds = new Set(OPENAI_MODEL_CATALOG.map((m) => m.id));
    assert.ok(openAiIds.has("gpt-6.3-astra"));
    assert.ok(openAiIds.has("gpt-6.2-sol"));
    assert.ok(openAiIds.has("gpt-5.6-sol"));
    assert.ok(openAiIds.has("gpt-image-2.6-flare"));
    assert.ok(openAiIds.has("gpt-image-2.6-sunburst"));
    assert.ok(openAiIds.has("gpt-4o-mini-tts"));
    assert.ok(openAiIds.has("gpt-audio-1.5"));
    assert.ok(openAiIds.has("gpt-transcribe"));
    assert.ok(openAiIds.has("gpt-live-1.1"));
    assert.ok(openAiIds.has("gpt-oss-120b"));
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
    assert.equal(
      sanitizeModelOverride("gemini-nano-banana-3"),
      "gemini-nano-banana-3"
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

  test("pickUser* respeitam preferências, modo Gemini unificado e escopo de chaves do sistema", () => {
    const runtime: UserRuntimeApiKeys = {
      userId: "user-test-1",
      preferences: {
        useCustomKeys: true,
        preferredTextProvider: "anthropic",
        preferredImageProvider: "openai",
      },
      activeProviders: {
        gemini: {
          provider: "gemini",
          apiKey: "gem-key",
          model: "gemini-4-hydrogen",
          imageModel: "gemini-nano-banana-3",
          audioModel: "gemini-3.8-flash-tts",
          transcribeModel: "gemini-3.5-transcribe",
          baseUrl: "",
        },
        anthropic: { provider: "anthropic", apiKey: "ant-key", model: "claude-sonnet-4-5", baseUrl: "" },
        openai: { provider: "openai", apiKey: "oa-key", model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1" },
        nvidia: { provider: "nvidia", apiKey: "nv-key", model: "meta/llama-3.3-70b-instruct", baseUrl: "https://integrate.api.nvidia.com/v1" },
      },
    };

    assert.equal(pickUserTextProvider(runtime)?.provider, "anthropic");
    assert.equal(pickUserImageProvider(runtime)?.provider, "openai");
    assert.equal(pickUserResearchProvider(runtime)?.provider, "anthropic");
    assert.equal(pickUserAudioProvider(runtime)?.provider, "openai");

    const geminiOnlyRuntime: UserRuntimeApiKeys = {
      userId: "user-gemini-only",
      preferences: {
        useCustomKeys: true,
        preferredTextProvider: "gemini",
        preferredImageProvider: "gemini",
        preferredAudioProvider: "gemini",
      },
      activeProviders: {
        gemini: {
          provider: "gemini",
          apiKey: "gem-key",
          model: "gemini-4-carbon",
          imageModel: "gemini-nano-banana-3",
          audioModel: "gemini-3.8-flash-tts",
          transcribeModel: "gemini-3.5-transcribe",
          baseUrl: "",
        },
      },
    };

    assert.equal(pickUserTextProvider(geminiOnlyRuntime)?.model, "gemini-4-carbon");
    const gemImg = pickUserImageProvider(geminiOnlyRuntime);
    assert.equal(gemImg?.provider, "gemini");
    assert.equal(gemImg?.model, "gemini-nano-banana-3");
    const gemAud = pickUserAudioProvider(geminiOnlyRuntime);
    assert.equal(gemAud?.provider, "gemini");
    assert.equal(gemAud?.transcribeModel, "gemini-3.5-transcribe");
    assert.deepEqual(pickUserGeminiTtsCredential(geminiOnlyRuntime), {
      apiKey: "gem-key",
      model: "gemini-3.8-flash-tts",
    });

    const systemScopedImagesRuntime: UserRuntimeApiKeys = {
      userId: "user-text-only-key",
      preferences: {
        useCustomKeys: true,
        preferredTextProvider: "gemini",
        preferredImageProvider: "system",
        preferredAudioProvider: "system",
      },
      activeProviders: geminiOnlyRuntime.activeProviders,
    };

    assert.equal(pickUserTextProvider(systemScopedImagesRuntime)?.provider, "gemini");
    assert.equal(pickUserImageProvider(systemScopedImagesRuntime), null);
    assert.equal(pickUserAudioProvider(systemScopedImagesRuntime), null);
    assert.equal(pickUserGeminiTtsCredential(systemScopedImagesRuntime), null);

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

    const replicateRuntime: UserRuntimeApiKeys = {
      userId: "user-replicate",
      preferences: { useCustomKeys: true, preferredTextProvider: "auto", preferredImageProvider: "replicate" },
      activeProviders: { replicate: {
        provider: "replicate", apiKey: "replicate-test-key", model: "black-forest-labs/flux-1.1-pro",
        imageModel: "black-forest-labs/flux-1.1-pro", baseUrl: "https://api.replicate.com/v1",
      } },
    };
    assert.equal(pickUserImageProvider(replicateRuntime)?.provider, "replicate");
    assert.equal(pickUserImageProvider(replicateRuntime)?.model, "black-forest-labs/flux-1.1-pro");
    assert.equal(pickUserTextProvider(replicateRuntime), null);

    const openAiOnlyRuntime: UserRuntimeApiKeys = {
      userId: "user-openai-only",
      preferences: {
        useCustomKeys: true,
        preferredTextProvider: "openai",
        preferredImageProvider: "openai",
        preferredAudioProvider: "openai",
      },
      activeProviders: {
        openai: {
          provider: "openai",
          apiKey: "oa-key",
          model: "gpt-6.3-astra",
          imageModel: "gpt-image-2.6-sunburst",
          audioModel: "gpt-audio-1.5",
          transcribeModel: "gpt-transcribe",
          baseUrl: "https://api.openai.com/v1",
        },
      },
    };

    assert.equal(pickUserTextProvider(openAiOnlyRuntime)?.model, "gpt-6.3-astra");
    const oaImg = pickUserImageProvider(openAiOnlyRuntime);
    assert.equal(oaImg?.provider, "openai");
    assert.equal(oaImg?.model, "gpt-image-2.6-sunburst");
    const oaAud = pickUserAudioProvider(openAiOnlyRuntime);
    assert.equal(oaAud?.provider, "openai");
    assert.equal(oaAud?.transcribeModel, "gpt-transcribe");
    assert.deepEqual(pickUserTtsCredential(openAiOnlyRuntime), {
      provider: "openai",
      apiKey: "oa-key",
      model: "gpt-audio-1.5",
    });

    const openAiTextOnlyImagesSystem: UserRuntimeApiKeys = {
      userId: "user-openai-text-only",
      preferences: {
        useCustomKeys: true,
        preferredTextProvider: "openai",
        preferredImageProvider: "system",
        preferredAudioProvider: "system",
      },
      activeProviders: openAiOnlyRuntime.activeProviders,
    };

    assert.equal(pickUserTextProvider(openAiTextOnlyImagesSystem)?.provider, "openai");
    assert.equal(pickUserImageProvider(openAiTextOnlyImagesSystem), null);
    assert.equal(pickUserAudioProvider(openAiTextOnlyImagesSystem), null);
    assert.equal(pickUserTtsCredential(openAiTextOnlyImagesSystem), null);
  });

  test("migração SQL protege user_api_keys e user_api_key_preferences com RLS e zero policies públicas", () => {
    const sql = readFileSync(
      path.join(process.cwd(), "supabase", "23_user_api_keys.sql"),
      "utf8"
    );
    const sqlV2 = readFileSync(
      path.join(process.cwd(), "supabase", "25_user_api_keys_gemini_models.sql"),
      "utf8"
    );
    const sqlReplicate = readFileSync(
      path.join(process.cwd(), "supabase", "29_replicate_image_provider.sql"),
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
    assert.ok(sqlV2.includes("image_model_override"));
    assert.ok(sqlV2.includes("preferred_audio_provider"));
    assert.ok(sqlReplicate.includes("'replicate'"));
    assert.ok(sqlReplicate.includes("preferred_image_provider"));
    assert.ok(schemaIdx.includes("29_replicate_image_provider.sql"));
    assert.ok(schemaIdx.includes("23_user_api_keys.sql"));
    assert.ok(schemaIdx.includes("25_user_api_keys_gemini_models.sql"));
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
    const modelsRouteSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "user-api-keys", "models", "route.ts"),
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

    assert.ok(modelsRouteSrc.includes("getAuthenticatedServerUser"));
    assert.ok(modelsRouteSrc.includes("isSameOriginRequest"));
    assert.ok(modelsRouteSrc.includes('"Cache-Control": "no-store"'));
    assert.ok(modelsRouteSrc.includes("discoverGeminiModelsForKey"));
    assert.ok(modelsRouteSrc.includes("discoverOpenAiModelsForKey"));

    assert.ok(panelSrc.includes("/api/user-api-keys"));
    assert.ok(panelSrc.includes("/api/user-api-keys/test"));
    assert.ok(panelSrc.includes("/api/user-api-keys/models"));
    assert.ok(panelSrc.includes("USER_API_PROVIDER_CATALOG"));
    assert.ok(panelSrc.includes("OPENAI_MODEL_CATALOG"));
    assert.ok(panelSrc.includes("Usar só OpenAI (Tudo)"));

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
      "app/api/audio-studio/generate-audio/route.ts",
      "app/api/whiteboard/tts/route.ts",
      "app/api/whiteboard/transcribe/route.ts",
      "app/api/hybrid/plan/route.ts",
      "app/api/hybrid/scene-director/route.ts",
      "app/api/hybrid/youtube-metadata/route.ts",
    ];
    for (const relPath of generationRoutes) {
      const src = readFileSync(path.join(process.cwd(), relPath), "utf8");
      assert.ok(
        src.includes("resolveUserRuntimeKeysForRequest"),
        `${relPath} deve resolver chaves opcionais do utilizador`
      );
    }

    const hybridImagesSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "hybrid", "images", "route.ts"),
      "utf8"
    );
    assert.ok(hybridImagesSrc.includes('"/api/image"'));
  });
});
