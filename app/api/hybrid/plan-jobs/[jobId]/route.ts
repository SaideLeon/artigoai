import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
type Context = { params: Promise<{ jobId: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const supabase = createClient(await cookies());
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ erro: "Inicie sessão." }, { status: 401 });
    const { jobId } = await context.params;
    const { data: job, error } = await supabase.from("hybrid_video_plan_jobs").select("id,project_id,status,total_chunks,completed_chunks,last_error,final_scenes,updated_at")
      .eq("id",jobId).eq("user_id",user.id).single();
    if (error || !job) return NextResponse.json({ erro: "Trabalho não encontrado." }, { status: 404 });
    const { data: chunks, error: chunksError } = await supabase.from("hybrid_video_plan_chunks")
      .select("chunk_index,start_time_seconds,end_time_seconds,status,attempt_count,error")
      .eq("job_id",jobId).eq("user_id",user.id).order("chunk_index");
    if (chunksError) throw chunksError;
    const counts = { completed: 0, processing: 0, pending: 0, failed: 0 };
    for (const chunk of chunks || []) if (chunk.status in counts) counts[chunk.status as keyof typeof counts]++;
    return NextResponse.json({ job, chunks: chunks || [], counts });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao consultar progresso." }, { status: 500 });
  }
}
