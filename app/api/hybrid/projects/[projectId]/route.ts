import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

const BUCKET = "hybrid-video-assets";
type Context = { params: Promise<{ projectId: string }> };
async function getContext() {
  const supabase = createClient(await cookies());
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Inicie sessão para aceder aos projetos de vídeo.");
  return { supabase, user };
}
export async function GET(_request: Request, context: Context) {
  try {
    const { supabase, user } = await getContext();
    const { projectId } = await context.params;
    const { data, error } = await supabase.from("hybrid_video_projects").select("*")
      .eq("id", projectId).eq("user_id", user.id).single();
    if (error || !data) return NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 });
    let audioUrl: string | null = null;
    if (data.audio_storage_path) {
      const signed = await supabase.storage.from(BUCKET).createSignedUrl(data.audio_storage_path, 3600);
      if (!signed.error) audioUrl = signed.data.signedUrl;
    }
    const { data: imageRows, error: imageError } = await supabase.from("hybrid_video_images")
      .select("scene_id,storage_path,prompt,start_time,end_time,provider,model")
      .eq("user_id", user.id).eq("video_id", projectId);
    if (imageError) throw imageError;
    const images = (imageRows || []).map(row => ({
      ...row, url: supabase.storage.from("article-images").getPublicUrl(row.storage_path).data.publicUrl,
    }));
    return NextResponse.json({ project: { ...data, audioUrl }, images });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao recuperar projeto." }, { status: 500 });
  }
}
export async function PUT(request: Request, context: Context) {
  try {
    const { supabase, user } = await getContext();
    const { projectId } = await context.params;
    const body = await request.json() as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof body.title === "string") patch.title = body.title.trim().slice(0, 120) || "Meu Projeto de Vídeo";
    if (["vertical","horizontal","square"].includes(String(body.format))) patch.format = body.format;
    if (typeof body.duration === "number" && Number.isFinite(body.duration) && body.duration >= 0 && body.duration <= 1800) patch.audio_duration_seconds = body.duration;
    if (Array.isArray(body.words) && body.words.length <= 8000) patch.words = body.words;
    if (Array.isArray(body.scenes) && body.scenes.length <= 2000) patch.scenes = body.scenes;
    if (body.exportSettings && typeof body.exportSettings === "object" && !Array.isArray(body.exportSettings)) patch.export_settings = body.exportSettings;
    if (typeof body.notes === "string") patch.notes = body.notes.slice(0, 4000);
    const { data, error } = await supabase.from("hybrid_video_projects").update(patch)
      .eq("id", projectId).eq("user_id", user.id).select("id,updated_at").single();
    if (error || !data) return NextResponse.json({ erro: "Não foi possível guardar o projeto." }, { status: 404 });
    return NextResponse.json({ saved: true, updatedAt: data.updated_at });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao guardar projeto." }, { status: 500 });
  }
}
export async function DELETE(_request: Request, context: Context) {
  try {
    const { supabase, user } = await getContext();
    const { projectId } = await context.params;
    const { data: project, error: readError } = await supabase.from("hybrid_video_projects")
      .select("audio_storage_path").eq("id", projectId).eq("user_id", user.id).single();
    if (readError || !project) return NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 });
    const { data: images } = await supabase.from("hybrid_video_images").select("storage_path")
      .eq("user_id", user.id).eq("video_id", projectId);
    const paths = (images || []).map(row => row.storage_path).filter((path): path is string => typeof path === "string" && path.startsWith(user.id + "/hybrid-video/"));
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await supabase.storage.from("article-images").remove(paths.slice(i, i + 100));
      if (error) throw error;
    }
    const { error: imageRowsError } = await supabase.from("hybrid_video_images").delete().eq("user_id", user.id).eq("video_id", projectId);
    if (imageRowsError) throw imageRowsError;
    if (project.audio_storage_path) {
      const { error } = await supabase.storage.from(BUCKET).remove([project.audio_storage_path]);
      if (error) throw error;
    }
    const { error } = await supabase.from("hybrid_video_projects").delete().eq("id", projectId).eq("user_id", user.id);
    if (error) throw error;
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao eliminar projeto." }, { status: 500 });
  }
}
