import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { isSolidBlackOrBlankImageBuffer } from "@/lib/image-generation";

export const runtime = "nodejs";
export const maxDuration = 30;

const BUCKET = "article-images";
const MAX_BYTES = 15 * 1024 * 1024;

type ValidImage = { bytes: Buffer; mime: "image/png" | "image/jpeg" | "image/webp"; ext: "png" | "jpg" | "webp" };

function validateImage(bytes: Buffer): ValidImage {
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error("A imagem está vazia ou excede 15 MB.");
  let mime: ValidImage["mime"];
  let ext: ValidImage["ext"];
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    mime = "image/png"; ext = "png";
  } else if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    mime = "image/jpeg"; ext = "jpg";
  } else if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    mime = "image/webp"; ext = "webp";
  } else {
    throw new Error("Formato não suportado. Envie uma imagem PNG, JPG ou WebP.");
  }
  const blankCheck = isSolidBlackOrBlankImageBuffer(bytes);
  if (blankCheck.blank) throw new Error(blankCheck.reason || "A imagem está vazia ou totalmente preta.");
  return { bytes, mime, ext };
}

function safeSegment(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 80) : "";
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    const videoId = safeSegment(form.get("videoId"));
    const sceneId = safeSegment(form.get("sceneId"));
    const prompt = typeof form.get("prompt") === "string" ? String(form.get("prompt")).trim().slice(0, 4000) : "";

    if (!(file instanceof File) || !videoId || !sceneId || !prompt) {
      return NextResponse.json({ erro: "Imagem, projeto, cena e prompt são obrigatórios." }, { status: 400 });
    }
    if (!file.type.startsWith("image/")) {
      return NextResponse.json({ erro: "O ficheiro selecionado não é uma imagem." }, { status: 400 });
    }

    const supabase = createClient(await cookies());
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ erro: "Inicie sessão para enviar imagens." }, { status: 401 });

    const { data: project, error: projectError } = await supabase.from("hybrid_video_projects")
      .select("id").eq("id", videoId).eq("user_id", user.id).maybeSingle();
    if (projectError || !project) return NextResponse.json({ erro: "Projeto não encontrado ou sem permissão." }, { status: 404 });

    const image = validateImage(Buffer.from(await file.arrayBuffer()));
    const path = user.id + "/hybrid-video/" + videoId + "/" + sceneId + "." + image.ext;
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, image.bytes, {
      contentType: image.mime, cacheControl: "31536000", upsert: true,
    });
    if (uploadError) throw new Error("Falha ao guardar a imagem: " + uploadError.message);

    const { data: publicData } = supabase.storage.from(BUCKET).getPublicUrl(path);
    const parseTime = (value: FormDataEntryValue | null) => {
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    };
    const { error: dbError } = await supabase.from("hybrid_video_images").upsert({
      user_id: user.id,
      video_id: videoId,
      scene_id: sceneId,
      storage_path: path,
      prompt,
      start_time: parseTime(form.get("startTime")),
      end_time: parseTime(form.get("endTime")),
      provider: "manual-upload",
      model: "external",
    }, { onConflict: "user_id,video_id,scene_id" });
    if (dbError) throw new Error("Imagem guardada, mas não foi possível registar a cena: " + dbError.message);

    return NextResponse.json({
      url: publicData.publicUrl,
      storagePath: path,
      provider: "manual-upload",
      mime: image.mime,
      bytes: image.bytes.length,
    });
  } catch (error) {
    return NextResponse.json({
      erro: error instanceof Error ? error.message : "Falha ao receber a imagem enviada.",
    }, { status: 500 });
  }
}
