import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { generateArticleText } from "@/lib/ai-providers";
import { pickUserTextProvider, resolveUserRuntimeKeysForRequest } from "@/lib/user-api-keys";
import { buildChunkPrompt, parseChunkScenes } from "@/lib/hybrid/chunked-plan";

export const maxDuration = 35;
type Context = { params: Promise<{ jobId: string }> };

export async function POST(_request: Request, context: Context) {
  const started = Date.now();
  let supabase: ReturnType<typeof createClient>;
  try {
    supabase = createClient(await cookies());
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ erro: "Inicie sessão para continuar o processamento." }, { status: 401 });
    const { jobId } = await context.params;
    const { data: job, error: jobError } = await supabase.from("hybrid_video_plan_jobs").select("*")
      .eq("id",jobId).eq("user_id",user.id).single();
    if (jobError || !job) return NextResponse.json({ erro: "Trabalho não encontrado." }, { status: 404 });
    if (job.status === "completed") return NextResponse.json({ completed: true, jobId, completedChunks: job.total_chunks, totalChunks: job.total_chunks });
    if (job.status === "failed" || job.status === "cancelled") return NextResponse.json({ erro: "Este trabalho está encerrado. Inicie uma nova tentativa.", status: job.status }, { status: 409 });

    // Recover a worker that was interrupted after claiming a chunk.
    const staleBefore = new Date(Date.now() - 3 * 60 * 1000).toISOString();
    await supabase.from("hybrid_video_plan_chunks").update({
      status: "failed", error: { message: "Processo interrompido; bloco disponibilizado para nova tentativa." },
    }).eq("job_id", jobId).eq("user_id", user.id).eq("status", "processing").lt("updated_at", staleBefore);

    const { data: claimed, error: claimError } = await supabase.rpc("claim_hybrid_video_plan_chunk", { p_job_id: jobId });
    if (claimError) throw claimError;
    const chunk = Array.isArray(claimed) ? claimed[0] : claimed;
    if (!chunk) {
      const { data: rows, error: rowsError } = await supabase.from("hybrid_video_plan_chunks")
        .select("id,status,attempt_count,chunk_index").eq("job_id",jobId).eq("user_id",user.id).order("chunk_index");
      if (rowsError) throw rowsError;
      const completed = (rows || []).filter(row => row.status === "completed").length;
      const exhausted = (rows || []).some(row => row.status !== "completed" && row.attempt_count >= 3);
      if (exhausted) {
        await supabase.from("hybrid_video_plan_jobs").update({ status: "failed", completed_chunks: completed, last_error: { message: "Um ou mais blocos esgotaram as tentativas." } }).eq("id",jobId).eq("user_id",user.id);
        return NextResponse.json({ erro: "Um bloco falhou três vezes. Os blocos concluídos foram preservados.", status: "failed", completedChunks: completed, totalChunks: job.total_chunks }, { status: 422 });
      }
      await supabase.from("hybrid_video_plan_jobs").update({ completed_chunks: completed }).eq("id",jobId).eq("user_id",user.id);
      return NextResponse.json({ waiting: true, completedChunks: completed, totalChunks: job.total_chunks });
    }

    const { data: previous } = await supabase.from("hybrid_video_plan_chunks").select("scenes")
      .eq("job_id",jobId).eq("user_id",user.id).eq("status","completed").lt("chunk_index",chunk.chunk_index).order("chunk_index",{ascending:false}).limit(1).maybeSingle();
    const previousScenes = Array.isArray(previous?.scenes) ? previous.scenes as Array<Record<string,unknown>> : [];
    const previousContext = previousScenes.slice(-3).map(scene => String(scene.visualGoal || scene.narration || "")).join(" | ").slice(0,700);
    try {
      const runtime = await resolveUserRuntimeKeysForRequest();
      const provider = pickUserTextProvider(runtime);
      const prompt = buildChunkPrompt({
        words: Array.isArray(chunk.words) ? chunk.words : [],
        start: Number(chunk.start_time_seconds), end: Number(chunk.end_time_seconds),
        chunkIndex: Number(chunk.chunk_index), totalChunks: Number(job.total_chunks),
        idioma: String(job.language || "Português"), styleNotes: String(job.style_notes || ""),
        format: job.format, previousContext,
      });
      const result = await generateArticleText(prompt, {
        userProvider: provider, timeoutMs: 27_000, perAttemptTimeoutMs: 24_000, maxModelsToTry: 1,
      });
      const scenes = parseChunkScenes(result.text, {
        start: Number(chunk.start_time_seconds), end: Number(chunk.end_time_seconds),
        format: job.format, chunkIndex: Number(chunk.chunk_index),
      });
      const { error: saveError } = await supabase.from("hybrid_video_plan_chunks").update({
        status: "completed", scenes, error: null, completed_at: new Date().toISOString(),
      }).eq("id",chunk.id).eq("job_id",jobId).eq("user_id",user.id);
      if (saveError) throw saveError;
      const { count, error: countError } = await supabase.from("hybrid_video_plan_chunks").select("id",{count:"exact",head:true})
        .eq("job_id",jobId).eq("user_id",user.id).eq("status","completed");
      if (countError) throw countError;
      await supabase.from("hybrid_video_plan_jobs").update({ completed_chunks: count || 0, last_error: null })
        .eq("id",jobId).eq("user_id",user.id);
      console.info("[hybrid-plan-jobs] chunk_completed", JSON.stringify({ jobId, chunkIndex: chunk.chunk_index, scenes: scenes.length, elapsedMs: Date.now()-started }));
      return NextResponse.json({ chunkIndex: chunk.chunk_index, chunkScenes: scenes.length, completedChunks: count || 0, totalChunks: job.total_chunks, done: (count || 0) >= job.total_chunks });
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).replace(/(Bearer\\s+)[A-Za-z0-9._-]+/gi,"$1[REDACTED]").slice(0,800);
      await supabase.from("hybrid_video_plan_chunks").update({ status: "failed", error: { message }, completed_at: null })
        .eq("id",chunk.id).eq("job_id",jobId).eq("user_id",user.id);
      await supabase.from("hybrid_video_plan_jobs").update({ last_error: { chunkIndex: chunk.chunk_index, message } })
        .eq("id",jobId).eq("user_id",user.id);
      throw error;
    }
  } catch (error) {
    console.error("[hybrid-plan-jobs] process_failed", error);
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao processar o bloco." }, { status: 500 });
  }
}
