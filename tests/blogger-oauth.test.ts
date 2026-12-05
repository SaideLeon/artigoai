import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { decrypt, encrypt } from "@/lib/crypto";

describe("Google Blogger OAuth — Cifragem, SQL e Rotas Seguras", () => {
  test("encrypt/decrypt AES-256-GCM cifra e decifra tokens corretamente com IV aleatório", () => {
    const prev = process.env.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");

    try {
      const secretToken = "1//0gFakeRefreshTokenForUnitTestingOnly";
      const enc1 = encrypt(secretToken);
      const enc2 = encrypt(secretToken);

      assert.notEqual(enc1, secretToken);
      assert.notEqual(enc1, enc2);
      assert.equal(decrypt(enc1), secretToken);
      assert.equal(decrypt(enc2), secretToken);

      // Rejeita ciphertext adulterado
      const tampered = Buffer.from(enc1, "base64");
      tampered[tampered.length - 1] ^= 0xff;
      assert.throws(() => decrypt(tampered.toString("base64")));
    } finally {
      if (prev === undefined) {
        delete process.env.TOKEN_ENCRYPTION_KEY;
      } else {
        process.env.TOKEN_ENCRYPTION_KEY = prev;
      }
    }
  });

  test("rejeita TOKEN_ENCRYPTION_KEY ausente ou com tamanho inválido", () => {
    const prev = process.env.TOKEN_ENCRYPTION_KEY;
    try {
      delete process.env.TOKEN_ENCRYPTION_KEY;
      assert.throws(() => encrypt("abc"), /TOKEN_ENCRYPTION_KEY/);

      process.env.TOKEN_ENCRYPTION_KEY = Buffer.from("short").toString("base64");
      assert.throws(() => encrypt("abc"), /32 bytes/);
    } finally {
      if (prev === undefined) {
        delete process.env.TOKEN_ENCRYPTION_KEY;
      } else {
        process.env.TOKEN_ENCRYPTION_KEY = prev;
      }
    }
  });

  test("migração SQL protege blogger_connections com RLS ativado e sem policies públicas", () => {
    const sql = readFileSync(
      path.join(process.cwd(), "supabase", "20_blogger_connections.sql"),
      "utf8"
    );
    assert.ok(sql.includes("create table if not exists public.blogger_connections"));
    assert.ok(sql.includes("refresh_token_enc text not null"));
    assert.ok(sql.includes("alter table public.blogger_connections enable row level security"));
    assert.equal(/create policy/i.test(sql), false);
  });

  test("rotas connect e callback validam sessão Supabase, CSRF state e usam apenas variáveis de servidor", () => {
    const connectSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "blogger", "connect", "route.ts"),
      "utf8"
    );
    const callbackSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "blogger", "callback", "route.ts"),
      "utf8"
    );
    const envExample = readFileSync(
      path.join(process.cwd(), ".env.example"),
      "utf8"
    );

    assert.ok(connectSrc.includes("@/utils/supabase/server"));
    assert.ok(connectSrc.includes("supabase.auth.getUser()"));
    assert.ok(connectSrc.includes("https://www.googleapis.com/auth/blogger"));
    assert.ok(connectSrc.includes('access_type: "offline"'));
    assert.ok(connectSrc.includes("blogger_state"));

    assert.ok(callbackSrc.includes("@/utils/supabase/server"));
    assert.ok(callbackSrc.includes("timingSafeEqual"));
    assert.ok(callbackSrc.includes("supabase.auth.getUser()"));
    assert.ok(callbackSrc.includes("encrypt(tok.refresh_token)"));
    assert.ok(callbackSrc.includes('from("blogger_connections")'));

    assert.ok(envExample.includes("TOKEN_ENCRYPTION_KEY="));
    assert.ok(envExample.includes("GOOGLE_CLIENT_ID="));
    assert.ok(envExample.includes("GOOGLE_CLIENT_SECRET="));
    assert.ok(envExample.includes("BLOGGER_REDIRECT_URI="));
  });
});
