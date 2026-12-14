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
function jsonField<T>(value: FormDataEntryValue | null, fallback: T): T {
  if (typeof value !== "string" || !value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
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
  let uploadedPath = "";
  try {
    const { supabase, user } = await getContext();
    const form = await request.formData();
    const audio = form.get("audio");
    if (!(audio instanceof File) || audio.size <= 0 || audio.size > MAX_AUDIO_BYTES)
      return NextResponse.json({ erro: "O áudio é obrigatório e deve ter até 50 MB." }, { status: 400 });
    const title = String(form.get("title") || "Meu Projeto de Vídeo").trim().slice(0, 120) || "Meu Projeto de Vídeo";
    const format = String(form.get("format") || "horizontal");
    if (!FORMATS.has(format)) return NextResponse.json({ erro: "Formato de vídeo inválido." }, { status: 400 });
    const duration = Number(form.get("duration") || 0);
    if (!Number.isFinite(duration) || duration < 0 || duration > 1800) return NextResponse.json({ erro: "Duração do áudio inválida." }, { status: 400 });
    const id = crypto.randomUUID();
    const ext = (audio.name.split(".").pop() || "audio").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "audio";
    uploadedPath = user.id + "/" + id + "/narration." + ext;
    const bytes = Buffer.from(await audio.arrayBuffer());
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(uploadedPath, bytes, {
      contentType: audio.type || "application/octet-stream", upsert: false, cacheControl: "3600",
    });
    if (uploadError) throw uploadError;
    const words = jsonField(form.get("words"), []);
    const notes = String(form.get("notes") || "").slice(0, 4000);
    const { data, error } = await supabase.from("hybrid_video_projects").insert({
      id, user_id: user.id, title, format, audio_storage_path: uploadedPath,
      audio_file_name: audio.name.slice(0, 240), audio_mime_type: audio.type || null,
      audio_duration_seconds: duration, words, notes,
    }).select("id,title,format,audio_duration_seconds,updated_at").single();
    if (error) throw error;
    return NextResponse.json({ project: data }, { status: 201 });
  } catch (error) {
    if (uploadedPath) {
      try { const { supabase } = await getContext(); await supabase.storage.from(BUCKET).remove([uploadedPath]); } catch {}
    }
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao criar projeto." }, { status: 500 });
  }
}
