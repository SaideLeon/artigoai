import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  POLLINATIONS_IMAGE_HEIGHT,
  POLLINATIONS_IMAGE_MODEL,
  POLLINATIONS_IMAGE_WIDTH,
} from "@/lib/ai-providers";
import {
  ESTILOS_IMAGEM,
  isValidEstiloImagemId,
  type EstiloImagemId,
} from "@/lib/types";

export const STYLE_SHOWCASE_BUCKET = "article-images";
const STYLE_SHOWCASE_TABLE = "style_showcase_images";
const MAX_CUSTOM_PROMPT_LENGTH = 800;

export type StyleShowcaseItem = {
  styleId: EstiloImagemId;
  imageUrl: string;
  storagePath: string | null;
  promptUsed: string;
  width: number;
  height: number;
  modelo: string;
  generatedBy: string | null;
  updatedAt: string;
};

export const DEFAULT_STYLE_SHOWCASE_PROMPTS: Record<EstiloImagemId, string> = {
  "editorial-flat":
    "A bright creative studio desk with an open digital notebook, botanical houseplant, stylized globe, and floating analytical cards symbolizing modern editorial writing and research",
  "fotografia-realista":
    "Editorial blogger and writer working on a sleek laptop beside an open ceramic coffee cup on a warm oak desk near a sunlit studio window, natural shallow depth of field",
  "realismo-cinematografico":
    "Writer working in a calm architectural studio overlooking a city skyline at golden hour, dramatic warm sunlight rays across an oak desk and open notebook, anamorphic depth",
  "render-3d-moderno":
    "A sculptural minimalist 3D composition of floating translucent glass cards, glossy geometric spheres, a sleek stylus, and glowing abstract article blocks on a clean studio plinth",
  "aquarela-editorial":
    "An expressive botanical conservatory study with an open watercolor journal, ceramic teapot, sunlit olive branches, and gentle pigment washes creating a serene creative retreat",
  "minimalista-geometrico":
    "Architectural geometric composition of balanced arches, stairs, circles, and abstract editorial columns casting crisp directional shadows in a refined modern gallery space",
};

export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    /^https?:\/\/\S+$/i.test(trimmed) ||
    /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(
      trimmed
    )
  ) {
    return trimmed;
  }
  return null;
}

export function sanitizeScenePrompt(
  styleId: EstiloImagemId,
  customPrompt?: unknown
): string {
  if (typeof customPrompt === "string") {
    const cleaned = customPrompt.replace(/[\r\n\t]+/g, " ").trim();
    if (cleaned.length >= 8) {
      return cleaned.slice(0, MAX_CUSTOM_PROMPT_LENGTH);
    }
  }
  return DEFAULT_STYLE_SHOWCASE_PROMPTS[styleId];
}

export function isStyleShowcaseMissingTableError(message?: string | null): boolean {
  if (!message) return false;
  return /relation .*style_showcase_images.* does not exist|Could not find the table .*style_showcase_images/i.test(
    message
  );
}

export function getPublicSupabaseReadClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    ""
  ).trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function mapRowToItem(row: Record<string, unknown>): StyleShowcaseItem | null {
  if (!isValidEstiloImagemId(row.style_id)) return null;
  const safeUrl = sanitizeImageUrl(row.image_url);
  if (!safeUrl) return null;

  return {
    styleId: row.style_id,
    imageUrl: safeUrl,
    storagePath:
      typeof row.storage_path === "string" && row.storage_path.trim()
        ? row.storage_path.trim()
        : null,
    promptUsed:
      typeof row.prompt_used === "string" && row.prompt_used.trim()
        ? row.prompt_used.trim()
        : DEFAULT_STYLE_SHOWCASE_PROMPTS[row.style_id],
    width: Math.max(
      256,
      Number(row.width ?? POLLINATIONS_IMAGE_WIDTH) || POLLINATIONS_IMAGE_WIDTH
    ),
    height: Math.max(
      256,
      Number(row.height ?? POLLINATIONS_IMAGE_HEIGHT) || POLLINATIONS_IMAGE_HEIGHT
    ),
    modelo:
      typeof row.modelo === "string" && row.modelo.trim()
        ? row.modelo.trim()
        : POLLINATIONS_IMAGE_MODEL,
    generatedBy:
      typeof row.generated_by === "string" && row.generated_by.trim()
        ? row.generated_by.trim()
        : null,
    updatedAt:
      typeof row.updated_at === "string" && row.updated_at.trim()
        ? row.updated_at.trim()
        : new Date().toISOString(),
  };
}

export async function listStyleShowcaseImages(
  client: SupabaseClient | null
): Promise<{ items: StyleShowcaseItem[]; migrationPending: boolean }> {
  if (!client) {
    return { items: [], migrationPending: false };
  }

  const { data, error } = await client
    .from(STYLE_SHOWCASE_TABLE)
    .select(
      "style_id, image_url, storage_path, prompt_used, width, height, modelo, generated_by, updated_at"
    );

  if (error) {
    if (isStyleShowcaseMissingTableError(error.message)) {
      return { items: [], migrationPending: true };
    }
    throw new Error(error.message);
  }

  const byStyle = new Map<EstiloImagemId, StyleShowcaseItem>();
  for (const row of (data as Array<Record<string, unknown>> | null) ?? []) {
    const mapped = mapRowToItem(row);
    if (mapped) {
      byStyle.set(mapped.styleId, mapped);
    }
  }

  const ordered = ESTILOS_IMAGEM.map((style) => byStyle.get(style.id)).filter(
    (item): item is StyleShowcaseItem => Boolean(item)
  );

  return { items: ordered, migrationPending: false };
}

function parseDataUrlBuffer(
  dataUrl: string
): { buffer: Buffer; mime: string; ext: string } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, "");
  try {
    const buffer = Buffer.from(base64, "base64");
    if (buffer.length === 0) return null;
    const ext =
      mime === "image/jpeg" || mime === "image/jpg"
        ? "jpg"
        : mime === "image/webp"
        ? "webp"
        : "png";
    return { buffer, mime, ext };
  } catch {
    return null;
  }
}

export async function persistStyleShowcaseImage(params: {
  admin: SupabaseClient;
  styleId: EstiloImagemId;
  rawImagePayload: string;
  promptUsed: string;
  generatedBy: string;
  width?: number;
  height?: number;
  modelo?: string;
}): Promise<StyleShowcaseItem> {
  const {
    admin,
    styleId,
    rawImagePayload,
    promptUsed,
    generatedBy,
    width,
    height,
    modelo,
  } = params;

  const { data: existingRow } = await admin
    .from(STYLE_SHOWCASE_TABLE)
    .select("storage_path")
    .eq("style_id", styleId)
    .maybeSingle();

  const previousStoragePath =
    typeof existingRow?.storage_path === "string" &&
    existingRow.storage_path.trim()
      ? existingRow.storage_path.trim()
      : null;

  let finalUrl = sanitizeImageUrl(rawImagePayload);
  let storagePath: string | null = null;

  const parsed = parseDataUrlBuffer(rawImagePayload);
  if (parsed) {
    const candidatePath = `style-showcase/${styleId}-${Date.now()}.${parsed.ext}`;
    let { error: uploadError } = await admin.storage
      .from(STYLE_SHOWCASE_BUCKET)
      .upload(candidatePath, parsed.buffer, {
        contentType: parsed.mime,
        cacheControl: "31536000",
        upsert: true,
      });

    if (uploadError && /not found|does not exist/i.test(uploadError.message)) {
      const { error: bucketError } = await admin.storage.createBucket(
        STYLE_SHOWCASE_BUCKET,
        { public: true }
      );
      if (!bucketError || /already exists/i.test(bucketError.message)) {
        const retry = await admin.storage
          .from(STYLE_SHOWCASE_BUCKET)
          .upload(candidatePath, parsed.buffer, {
            contentType: parsed.mime,
            cacheControl: "31536000",
            upsert: true,
          });
        uploadError = retry.error;
      }
    }

    if (!uploadError) {
      const { data: pub } = admin.storage
        .from(STYLE_SHOWCASE_BUCKET)
        .getPublicUrl(candidatePath);
      if (pub?.publicUrl) {
        finalUrl = pub.publicUrl;
        storagePath = candidatePath;
      }
    } else {
      console.warn(
        `[StyleShowcase] Falha ao gravar no bucket ${STYLE_SHOWCASE_BUCKET}:`,
        uploadError.message
      );
    }
  }

  if (!finalUrl) {
    throw new Error("Formato de imagem gerado inválido para armazenamento.");
  }

  const nowIso = new Date().toISOString();
  const { data: upserted, error: upsertError } = await admin
    .from(STYLE_SHOWCASE_TABLE)
    .upsert(
      {
        style_id: styleId,
        image_url: finalUrl,
        storage_path: storagePath,
        prompt_used: promptUsed,
        width: width ?? POLLINATIONS_IMAGE_WIDTH,
        height: height ?? POLLINATIONS_IMAGE_HEIGHT,
        modelo: modelo || POLLINATIONS_IMAGE_MODEL,
        generated_by: generatedBy,
        updated_at: nowIso,
      },
      { onConflict: "style_id" }
    )
    .select(
      "style_id, image_url, storage_path, prompt_used, width, height, modelo, generated_by, updated_at"
    )
    .single<Record<string, unknown>>();

  if (upsertError || !upserted) {
    if (isStyleShowcaseMissingTableError(upsertError?.message)) {
      throw new Error(
        "Tabela public.style_showcase_images não encontrada no Supabase. Execute a migração supabase/22_style_showcase_images.sql no SQL Editor."
      );
    }
    throw new Error(
      upsertError?.message || "Falha ao salvar imagem do estilo no banco de dados."
    );
  }

  if (previousStoragePath && previousStoragePath !== storagePath) {
    await admin.storage
      .from(STYLE_SHOWCASE_BUCKET)
      .remove([previousStoragePath])
      .catch(() => null);
  }

  const mapped = mapRowToItem(upserted);
  if (!mapped) {
    throw new Error("Registo salvo com formato inesperado.");
  }
  return mapped;
}

export async function removeStyleShowcaseImage(params: {
  admin: SupabaseClient;
  styleId: EstiloImagemId;
}): Promise<void> {
  const { admin, styleId } = params;
  const { data: existingRow } = await admin
    .from(STYLE_SHOWCASE_TABLE)
    .select("storage_path")
    .eq("style_id", styleId)
    .maybeSingle();

  const { error } = await admin
    .from(STYLE_SHOWCASE_TABLE)
    .delete()
    .eq("style_id", styleId);

  if (error && !isStyleShowcaseMissingTableError(error.message)) {
    throw new Error(error.message);
  }

  const storagePath =
    typeof existingRow?.storage_path === "string"
      ? existingRow.storage_path.trim()
      : "";
  if (storagePath) {
    await admin.storage
      .from(STYLE_SHOWCASE_BUCKET)
      .remove([storagePath])
      .catch(() => null);
  }
}
