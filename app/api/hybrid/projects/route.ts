import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

const BUCKET = "hybrid-video-assets";
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const FORMATS = new Set(["vertical", "horizontal", "square"]);
async function getContext() {
  const supabase = createClient(await cookies());
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Inicie sessão para aceder aos projetos de vídeo.");
  return { supabase, user };
}
export async function GET() {
  try {
    const { supabase, user } = await getContext();
    const { data, error } = await supabase.from("hybrid_video_projects")
      .select("id,title,format,audio_duration_seconds,created_at,updated_at")
      .eq("user_id", user.id).order("updated_at", { ascending: false }).limit(100);
    if (error) throw error;
    return NextResponse.json({ projects: data || [] });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao listar projetos." }, { status: 500 });
  }
}
export async function POST(request: Request) {
  try {
    const { supabase, user } = await getContext();
    const body = await request.json() as Record<string, unknown>;
    const fileName = typeof body.fileName === "string" ? body.fileName.slice(0, 240) : "";
    const mimeType = typeof body.mimeType === "string" ? body.mimeType.slice(0, 120) : "";
    const fileSize = Number(body.fileSize);
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) || "Meu Projeto de Vídeo" : "Meu Projeto de Vídeo";
    const format = String(body.format || "horizontal");
    const duration = Number(body.duration || 0);
    if (!fileName || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_AUDIO_BYTES)
      return NextResponse.json({ erro: "O áudio é obrigatório e deve ter até 50 MB." }, { status: 400 });
    if (!FORMATS.has(format)) return NextResponse.json({ erro: "Formato de vídeo inválido." }, { status: 400 });
    if (!Number.isFinite(duration) || duration < 0 || duration > 1800) return NextResponse.json({ erro: "Duração do áudio inválida." }, { status: 400 });
    const id = crypto.randomUUID();
    const ext = (fileName.split(".").pop() || "audio").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "audio";
    const path = user.id + "/" + id + "/narration." + ext;
    const words = Array.isArray(body.words) && body.words.length <= 8000 ? body.words : [];
    const notes = typeof body.notes === "string" ? body.notes.slice(0, 4000) : "";
    const { error: insertError } = await supabase.from("hybrid_video_projects").insert({
      id, user_id: user.id, title, format, audio_storage_path: path,
      audio_file_name: fileName, audio_mime_type: mimeType || null,
      audio_duration_seconds: duration, words, notes,
    });
    if (insertError) throw insertError;
    const { data: signed, error: signedError } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false });
    if (signedError || !signed) {
      await supabase.from("hybrid_video_projects").delete().eq("id", id).eq("user_id", user.id);
      throw signedError || new Error("Não foi possível preparar o envio seguro do áudio.");
    }
    return NextResponse.json({ project: { id, title, format, audio_duration_seconds: duration }, upload: { path, token: signed.token } }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao criar projeto." }, { status: 500 });
  }
}
