import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { normalizeHybridScenes, type HybridPlanScene } from "@/lib/hybrid/plan-rules";
type Context = { params: Promise<{ jobId: string }> };
export async function POST(_request: Request, context: Context) {
  try {
    const supabase = createClient(await cookies());
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ erro: "Inicie sessão." }, { status: 401 });
    const { jobId } = await context.params;
    const { data: job, error: jobError } = await supabase.from("hybrid_video_plan_jobs").select("*").eq("id",jobId).eq("user_id",user.id).single();
    if (jobError || !job) return NextResponse.json({ erro: "Trabalho não encontrado." }, { status: 404 });
    if (job.status === "completed" && Array.isArray(job.final_scenes) && job.final_scenes.length)
      return NextResponse.json({ scenes: job.final_scenes, completed: true });
    const { data: chunks, error: chunksError } = await supabase.from("hybrid_video_plan_chunks").select("chunk_index,status,scenes")
      .eq("job_id",jobId).eq("user_id",user.id).order("chunk_index");
    if (chunksError) throw chunksError;
    if (!chunks || chunks.length !== job.total_chunks || chunks.some(chunk => chunk.status !== "completed"))
      return NextResponse.json({ erro: "Ainda existem blocos por concluir.", completedChunks: (chunks || []).filter(c=>c.status==="completed").length, totalChunks: job.total_chunks }, { status: 409 });
    const combined = chunks.flatMap(chunk => Array.isArray(chunk.scenes) ? chunk.scenes as HybridPlanScene[] : [])
      .sort((a,b)=>a.startTime-b.startTime)
      .map((scene,index)=>({...scene,id:"scene-"+(index+1)}));
    if (!combined.length) throw new Error("Os blocos não produziram cenas.");
    const scenes = normalizeHybridScenes(combined, Number(job.duration_seconds), job.format);
    const { error: projectError } = await supabase.from("hybrid_video_projects").update({ scenes, active_plan_job_id: jobId })
      .eq("id",job.project_id).eq("user_id",user.id);
    if (projectError) throw projectError;
    const { error: updateError } = await supabase.from("hybrid_video_plan_jobs").update({
      status:"completed", completed_chunks:job.total_chunks, final_scenes:scenes, completed_at:new Date().toISOString(), last_error:null,
    }).eq("id",jobId).eq("user_id",user.id);
    if (updateError) throw updateError;
    return NextResponse.json({ scenes, completed:true, totalChunks:job.total_chunks });
  } catch (error) {
    console.error("[hybrid-plan-jobs] finalize_failed",error);
    return NextResponse.json({ erro:error instanceof Error?error.message:"Falha ao finalizar plano." },{status:500});
  }
}
