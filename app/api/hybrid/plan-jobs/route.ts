import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { cleanTimedWords, splitWordsIntoChunks } from "@/lib/hybrid/chunked-plan";

export const maxDuration = 15;

export async function POST(request: Request) {
  try {
    const supabase = createClient(await cookies());
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ erro: "Inicie sessão para gerar o plano." }, { status: 401 });
    const body = await request.json() as Record<string, unknown>;
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const duration = Number(body.durationSeconds);
    const format = body.format === "horizontal" || body.format === "square" ? body.format : "vertical";
    if (!projectId || !Number.isFinite(duration) || duration < 2 || duration > 1800)
      return NextResponse.json({ erro: "Projeto ou duração inválidos." }, { status: 400 });
    const { data: project, error: projectError } = await supabase.from("hybrid_video_projects")
      .select("id,active_plan_job_id").eq("id", projectId).eq("user_id", user.id).single();
    if (projectError || !project) return NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 });

    if (project.active_plan_job_id) {
      const { data: active } = await supabase.from("hybrid_video_plan_jobs").select("id,status,total_chunks,completed_chunks")
        .eq("id", project.active_plan_job_id).eq("user_id", user.id).maybeSingle();
      if (active && ["queued","processing"].includes(active.status))
        return NextResponse.json({ jobId: active.id, totalChunks: active.total_chunks, completedChunks: active.completed_chunks, resumed: true });
      if (active && active.status === "failed") {
        const { error: resetError } = await supabase.from("hybrid_video_plan_chunks").update({ status: "pending", attempt_count: 0, error: null, completed_at: null })
          .eq("job_id", active.id).eq("user_id", user.id).eq("status", "failed");
        if (resetError) throw resetError;
        const { error: resumeError } = await supabase.from("hybrid_video_plan_jobs").update({ status: "queued", last_error: null, completed_at: null })
          .eq("id", active.id).eq("user_id", user.id);
        if (resumeError) throw resumeError;
        return NextResponse.json({ jobId: active.id, totalChunks: active.total_chunks, completedChunks: active.completed_chunks, resumed: true });
      }
    }

    const words = cleanTimedWords(body.words, duration);
    if (!words.length || words.length > 8000) return NextResponse.json({ erro: "É necessário enviar até 8.000 palavras com timestamps." }, { status: 400 });
    const chunks = splitWordsIntoChunks(words, 40);
    if (!chunks.length || chunks.length > 300) return NextResponse.json({ erro: "Não foi possível dividir a narração em blocos válidos." }, { status: 400 });
    const { data: job, error: jobError } = await supabase.from("hybrid_video_plan_jobs").insert({
      user_id: user.id, project_id: projectId, status: "queued", format,
      language: typeof body.idioma === "string" ? body.idioma.slice(0,60) : "Português",
      style_notes: typeof body.styleNotes === "string" ? body.styleNotes.slice(0,1000) : "",
      duration_seconds: duration, input_word_count: words.length, total_chunks: chunks.length, completed_chunks: 0,
    }).select("id").single();
    if (jobError || !job) throw jobError || new Error("Não foi possível criar o trabalho de planeamento.");
    const rows = chunks.map(chunk => ({
      job_id: job.id, user_id: user.id, chunk_index: chunk.chunkIndex,
      start_time_seconds: chunk.startTimeSeconds, end_time_seconds: chunk.endTimeSeconds, words: chunk.words,
    }));
    const { error: chunkError } = await supabase.from("hybrid_video_plan_chunks").insert(rows);
    if (chunkError) {
      await supabase.from("hybrid_video_plan_jobs").delete().eq("id",job.id).eq("user_id",user.id);
      throw chunkError;
    }
    const { error: linkError } = await supabase.from("hybrid_video_projects").update({ active_plan_job_id: job.id })
      .eq("id",projectId).eq("user_id",user.id);
    if (linkError) throw linkError;
    return NextResponse.json({ jobId: job.id, totalChunks: chunks.length, completedChunks: 0, resumed: false }, { status: 201 });
  } catch (error) {
    console.error("[hybrid-plan-jobs] create_failed", error);
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao criar o trabalho por blocos." }, { status: 500 });
  }
}
