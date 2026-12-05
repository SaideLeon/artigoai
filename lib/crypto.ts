import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

function getEncryptionKey(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim().replace(/^["']|["']$/g, "");
  if (!raw) {
    throw new Error(
      "Chave de cifragem não configurada: defina TOKEN_ENCRYPTION_KEY."
    );
  }
  const keyBuf = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  if (keyBuf.length !== 32) {
    throw new Error(
      "TOKEN_ENCRYPTION_KEY inválida: deve conter 32 bytes em base64 (ex.: openssl rand -base64 32)."
    );
  }
  return keyBuf;
}

export function encrypt(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64");
}

export function decrypt(data: string): string {
  const buf = Buffer.from(data, "base64");
  if (buf.length < 28) {
    throw new Error("Payload cifrado inválido.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    buf.subarray(0, 12)
  );
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([
    decipher.update(buf.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
}
