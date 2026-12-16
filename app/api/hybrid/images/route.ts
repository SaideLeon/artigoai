import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { isSolidBlackOrBlankImageBuffer } from "@/lib/image-generation";

export const maxDuration = 60;
const BUCKET = "article-images";
const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED_HOSTS = new Set(["files.oaiusercontent.com", "oaidalleapiprodscus.blob.core.windows.net"]);

type ValidImage = { bytes: Buffer; mime: "image/png" | "image/jpeg" | "image/webp"; ext: "png" | "jpg" | "webp" };

function segment(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 80) : "";
}

function validate(bytes: Buffer, declared = ""): ValidImage {
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error("A imagem está vazia ou excede 15 MB.");
  let mime: ValidImage["mime"];
  let ext: ValidImage["ext"];
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) { mime = "image/png"; ext = "png"; }
  else if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) { mime = "image/jpeg"; ext = "jpg"; }
  else if (bytes.length >= 12 && bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP") { mime = "image/webp"; ext = "webp"; }
  else throw new Error("A geração não devolveu um ficheiro PNG, JPEG ou WebP válido.");
  if (declared && !declared.toLowerCase().startsWith(mime)) throw new Error("O MIME declarado não corresponde ao formato real da imagem.");
  const blackCheck = isSolidBlackOrBlankImageBuffer(bytes);
  if (blackCheck.blank) {
    throw new Error(blackCheck.reason || "A geração devolveu uma imagem totalmente preta.");
  }
  return { bytes, mime, ext };
}

async function resolveImage(value: unknown): Promise<ValidImage> {
  if (typeof value !== "string" || !value.trim()) throw new Error("A API não devolveu uma imagem.");
  if (value.startsWith("data:image/")) {
    const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([\s\S]+)$/i.exec(value.trim());
    if (!match) throw new Error("Base64 de imagem inválido.");
    return validate(Buffer.from(match[2].replace(/\s+/g,""), "base64"), match[1].toLowerCase().replace("image/jpg","image/jpeg"));
  }
  const url = new URL(value);
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) throw new Error("URL externa de imagem não autorizada.");
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Falha ao descarregar imagem gerada: " + response.status);
  return validate(Buffer.from(await response.arrayBuffer()), response.headers.get("content-type")?.split(";")[0].trim() || "");
}

async function context() {
  const supabase = createClient(await cookies());
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Inicie sessão para guardar as imagens do vídeo.");
  return { supabase, user };
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { prompt?: unknown; plano?: unknown; videoId?: unknown; sceneId?: unknown; startTime?: unknown; endTime?: unknown; format?: unknown };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0,4000) : "";
    const videoId = segment(body.videoId);
    const sceneId = segment(body.sceneId);
    const format =
      body.format === "horizontal"
        ? "horizontal"
        : body.format === "square"
        ? "square"
        : "vertical";
    const imgWidth = format === "horizontal" ? 1344 : format === "square" ? 1024 : 768;
    const imgHeight = format === "horizontal" ? 768 : format === "square" ? 1024 : 1344;
    if (!prompt || !videoId || !sceneId) return NextResponse.json({ erro: "Prompt, vídeo e cena são obrigatórios." }, { status: 400 });

    const { supabase, user } = await context();

    // Reutiliza a geração de imagens existente sem modificar o endpoint usado pelos artigos.
    const headers = new Headers({ "Content-Type": "application/json" });
    const cookie = request.headers.get("cookie");
    const forwardedFor = request.headers.get("x-forwarded-for");
    if (cookie) headers.set("cookie", cookie);
    if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);
    const generatedResponse = await fetch(new URL("/api/image", request.url), {
      method: "POST", headers, body: JSON.stringify({ prompt, plano: body.plano, width: imgWidth, height: imgHeight }),
      cache: "no-store", signal: AbortSignal.timeout(55000),
    });
    const generated = await generatedResponse.json().catch(() => null) as { url?: unknown; erro?: string; code?: string; provider?: string; provedor?: string; modelo?: string; retryable?: boolean } | null;
    if (!generatedResponse.ok || !generated?.url) {
      return NextResponse.json({
        erro: generated?.erro || "Falha na geração da imagem.",
        ...(generated?.code ? { code: generated.code } : {}),
        ...(generated?.provider ? { provider: generated.provider } : {}),
        ...(generated?.retryable ? { retryable: true } : {}),
      }, { status: generatedResponse.status || 502 });
    }

    const image = await resolveImage(generated.url);
    const path = user.id + "/hybrid-video/" + videoId + "/" + sceneId + "." + image.ext;
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, image.bytes, { contentType: image.mime, cacheControl: "31536000", upsert: true });
    if (uploadError) throw new Error("Falha ao guardar imagem no Supabase: " + uploadError.message);

    const { data: publicData } = supabase.storage.from(BUCKET).getPublicUrl(path);
    const { error: dbError } = await supabase.from("hybrid_video_images").upsert({
      user_id: user.id, video_id: videoId, scene_id: sceneId, storage_path: path, prompt,
      start_time: Number.isFinite(Number(body.startTime)) ? Number(body.startTime) : null,
      end_time: Number.isFinite(Number(body.endTime)) ? Number(body.endTime) : null,
      provider: generated.provedor || null, model: generated.modelo || null,
    }, { onConflict: "user_id,video_id,scene_id" });
    if (dbError) throw new Error("Imagem guardada, mas falhou o registo: " + dbError.message);
    return NextResponse.json({ url: publicData.publicUrl, storagePath: path, provedor: generated.provedor, modelo: generated.modelo, mime: image.mime, bytes: image.bytes.length });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao guardar imagem." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const { supabase, user } = await context();
    const videoId = segment(new URL(request.url).searchParams.get("videoId"));
    if (!videoId) return NextResponse.json({ erro: "Informe o identificador do vídeo." }, { status: 400 });
    const { data, error } = await supabase.from("hybrid_video_images")
      .select("scene_id,storage_path,prompt,start_time,end_time,provider,model,created_at")
      .eq("user_id", user.id).eq("video_id", videoId).order("start_time", { ascending: true });
    if (error) throw error;
    const images = (data || []).map(item => ({ ...item, url: supabase.storage.from(BUCKET).getPublicUrl(item.storage_path).data.publicUrl }));
    return NextResponse.json({ images });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao recuperar imagens." }, { status: 500 });
  }
}
export async function DELETE() {
  try {
    const { supabase, user } = await context();
    const { data: rows, error: listError } = await supabase
      .from("hybrid_video_images")
      .select("storage_path")
      .eq("user_id", user.id);
    if (listError) throw listError;

    const paths = [...new Set((rows || []).map(row => row.storage_path).filter(
      (path): path is string => typeof path === "string" && path.startsWith(user.id + "/hybrid-video/")
    ))];

    for (let offset = 0; offset < paths.length; offset += 100) {
      const batch = paths.slice(offset, offset + 100);
      if (!batch.length) continue;
      const { error: storageError } = await supabase.storage.from(BUCKET).remove(batch);
      if (storageError) throw new Error("Falha ao eliminar ficheiros do Supabase Storage: " + storageError.message);
    }

    const { error: deleteError, count } = await supabase
      .from("hybrid_video_images")
      .delete({ count: "exact" })
      .eq("user_id", user.id);
    if (deleteError) throw deleteError;

    return NextResponse.json({ deleted: count ?? paths.length, storageDeleted: paths.length });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao eliminar imagens guardadas." }, { status: 500 });
  }
}
