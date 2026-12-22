"use client";
import { useRef, useState } from "react";
import { Archive, FileJson, Loader2, Upload } from "lucide-react";
import { unzipSync, strFromU8 } from "fflate";
import { normalizeCinematicCameraMotion } from "@/lib/hybrid/cinematic-slides";

type Scene = { id: string; startTime: number; endTime: number; engine: "kinetic" | "image"; narration: string; visualGoal?: string; imagePrompt?: string; promptForExport?: string; imageUrl?: string; cameraMotion?: string; cameraMotionOverride?: string; cameraDirection?: string; cameraIntensity?: number; imageComposition?: string; slideTransition?: string; environmentEffect?: string; environmentIntensity?: number };
type Word = { w?: string; word?: string; ini?: number; fim?: number; start?: number; end?: number };
type ManifestImage = { image_id: string; scene_id: string; file: string; prompt: string; start_time: number; end_time: number };
type Props = { projectId: string; projectTitle: string; format: string; duration: number; scenes: Scene[]; words: Word[]; onImported: () => Promise<void> | void };

function saveText(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}
function slug(value: string) { return value.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "projeto"; }
function mimeFor(path: string) { const ext = path.toLowerCase().split(".").pop(); return ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : ""; }

export default function HybridVisualPackageTools(props: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function exportProject() {
    if (!props.projectId) { setError("Guarde primeiro o projeto para obter identificadores permanentes."); return; }
    const images = props.scenes.filter(s => s.engine === "image").map((s, index) => ({
      image_id: "image_" + s.id, scene_id: s.id, file: "images/scene_" + String(index + 1).padStart(3, "0") + "_" + slug(s.id) + ".png",
      prompt: s.promptForExport || s.imagePrompt || s.visualGoal || "", start_time: s.startTime, end_time: s.endTime,
      narration: s.narration, visual_goal: s.visualGoal || "", current_image_url: s.imageUrl || null,
    }));
    const manifest = {
      schema_version: "ohona.visual-project.v1", exported_at: new Date().toISOString(), project_id: props.projectId,
      project: { title: props.projectTitle, format: props.format, duration_seconds: props.duration, visual_style: "aged_classical_biblical_painting" },
      timeline: props.scenes.map((s, i) => ({
        order: i + 1, scene_id: s.id, engine: s.engine, start_time: s.startTime, end_time: s.endTime,
        duration_seconds: Number((s.endTime - s.startTime).toFixed(3)), narration: s.narration,
        visual_goal: s.visualGoal || "", image_prompt: s.engine === "image" ? s.promptForExport || s.imagePrompt || s.visualGoal || "" : "",
        image_id: s.engine === "image" ? "image_" + s.id : null, image_url: s.imageUrl || null,
        camera: s.engine === "image" ? { motion: normalizeCinematicCameraMotion(s.cameraMotionOverride && s.cameraMotionOverride !== "auto" ? s.cameraMotionOverride : s.cameraMotion), direction: s.cameraDirection || "right", intensity: s.cameraIntensity ?? 0.3 } : null,
        composition: s.imageComposition || null, slide_transition: s.slideTransition || null,
        environment_effect: s.environmentEffect || "none", environment_intensity: s.environmentIntensity ?? 0,
      })),
      images, timed_words: props.words.map(w => ({ word: w.word ?? w.w ?? "", start: w.start ?? w.ini ?? 0, end: w.end ?? w.fim ?? 0 })),
      import_contract: { preserve_project_id: true, preserve_scene_ids: true, map_by: "scene_id", one_image_per_scene: true, do_not_change_timeline: true },
    };
    const base = slug(props.projectTitle);
    saveText(base + "_ohona_visual_manifest.json", JSON.stringify(manifest, null, 2), "application/json;charset=utf-8");
    saveText(base + "_instrucoes_chatgpt.md", [
      "# Instruções para gerar imagens do projeto Ohona",
      "",
      "Leia o manifesto JSON completo e gere uma imagem individual para cada entrada da lista images.",
      "Respeite o prompt, a narração e os tempos. Use obrigatoriamente pintura bíblica clássica envelhecida, com aparência de obra de arte antiga: textura de tela visível, pinceladas tradicionais, manchas, grãos, pigmentos irregulares e desbotados, pátina, craquelado, pequenas rachaduras e desgaste natural de verniz. A imagem deve parecer uma pintura histórica preservada durante séculos, não uma fotografia antiga apenas filtrada. NÃO gerar realismo cinematográfico, fotografia moderna, fotorrealismo, pele hiper-realista, renderização 3D ou acabamento digital contemporâneo. Pessoas, vestuário, acessórios, arquitetura e ambiente devem corresponder à época e cultura narradas. Quando um objeto for o foco, mostre uma pessoa visível a interagir com ele; nunca entregue objetos isolados.",
      "Não altere project_id, scene_id, image_id, start_time, end_time, narração nem ordem.",
      "",
      "Entregue um ZIP com images/ (um ficheiro individual por imagem, usando exatamente o caminho indicado em images[].file), ohona_import_manifest.json e INSTRUCOES_IMPORTACAO.md.",
      "O manifesto de importação deve conter schema_version igual a ohona.visual-project.v1, project_id original e images com image_id, scene_id, file, prompt, start_time e end_time.",
      "Use PNG, JPG ou WebP. Não crie mosaicos ou colagens. Cada ficheiro deve conter uma única imagem. O Ohona fará o upload e associará os ficheiros às cenas existentes.",
    ].join("\n"), "text/markdown;charset=utf-8");
    setError(""); setMessage("Manifesto JSON e instruções descarregados.");
  }

  async function importPackage(file: File) {
    setError(""); setMessage("");
    if (!props.projectId) { setError("Guarde primeiro o projeto antes de importar imagens."); return; }
    if (!file.name.toLowerCase().endsWith(".zip") || !file.size || file.size > 200 * 1024 * 1024) { setError("Selecione um ZIP válido até 200 MB."); return; }
    setBusy(true);
    try {
      const zip = unzipSync(new Uint8Array(await file.arrayBuffer()));
      const manifestBytes = zip["ohona_import_manifest.json"] || zip["manifest.json"];
      if (!manifestBytes) throw new Error("O ZIP não contém ohona_import_manifest.json.");
      const manifest = JSON.parse(strFromU8(manifestBytes)) as { schema_version: string; project_id: string; images: ManifestImage[] };
      if (manifest.schema_version !== "ohona.visual-project.v1" || !Array.isArray(manifest.images)) throw new Error("Formato de manifesto não suportado.");
      if (manifest.project_id !== props.projectId) throw new Error("Este pacote pertence a outro projeto. Exporte o manifesto a partir do projeto que pretende atualizar.");
      if (!manifest.images.length || manifest.images.length > 300) throw new Error("O pacote deve conter entre 1 e 300 imagens.");
      const known = new Map(props.scenes.filter(s => s.engine === "image").map(s => [s.id, s])); const seen = new Set<string>(); const seenImageIds = new Set<string>();
      const tasks = manifest.images.map(item => {
        if (!item || !item.scene_id || !item.image_id || !item.file || typeof item.prompt !== "string") throw new Error("Existe uma entrada incompleta no manifesto.");
        const targetScene = known.get(item.scene_id);
        if (!targetScene) throw new Error("Cena de imagem não encontrada no projeto: " + item.scene_id);
        if (seenImageIds.has(item.image_id)) throw new Error("O manifesto contém um image_id duplicado: " + item.image_id);
        seenImageIds.add(item.image_id);
        if (!Number.isFinite(item.start_time) || !Number.isFinite(item.end_time) || Math.abs(item.start_time - targetScene.startTime) > 0.05 || Math.abs(item.end_time - targetScene.endTime) > 0.05) throw new Error("Os tempos da imagem não correspondem à timeline original da cena " + item.scene_id + ".");
        if (seen.has(item.scene_id)) throw new Error("Há mais de uma imagem para a mesma cena. Esta versão associa uma imagem por cena.");
        seen.add(item.scene_id);
        const path = item.file.replaceAll(String.fromCharCode(92), "/");
        if (path.startsWith("/") || path.split("/").includes("..")) throw new Error("Caminho de imagem inválido no manifesto.");
        const bytes = zip[path]; const mime = mimeFor(path);
        if (!bytes || !mime) throw new Error("Imagem ausente ou formato não suportado: " + path);
        if (!bytes.length || bytes.length > 15 * 1024 * 1024) throw new Error("A imagem excede 15 MB ou está vazia: " + path);
        const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime });
        return { item, file: new File([blob], path.split("/").pop() || "scene-image", { type: mime }) };
      });
      for (let i = 0; i < tasks.length; i++) {
        const { item, file: imageFile } = tasks[i]; setMessage("A importar imagem " + (i + 1) + " de " + tasks.length + "…");
        const form = new FormData(); form.set("file", imageFile); form.set("videoId", props.projectId);
        form.set("sceneId", item.scene_id); form.set("prompt", item.prompt.slice(0, 4000));
        form.set("startTime", String(item.start_time)); form.set("endTime", String(item.end_time));
        const response = await fetch("/api/hybrid/images/upload", { method: "POST", body: form });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.erro || "Falha ao importar a cena " + item.scene_id + ".");
      }
      await props.onImported(); setMessage(tasks.length + " imagens importadas e associadas às cenas.");
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível importar o ZIP."); }
    finally { setBusy(false); if (inputRef.current) inputRef.current.value = ""; }
  }

  return <section className="flex flex-col gap-3 rounded-2xl border border-indigo-200 bg-white p-3 shadow-sm dark:border-indigo-900/70 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0">
      <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white"><Archive className="h-4 w-4 text-indigo-600" /> Pacote visual do projeto</div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Exporte prompts e timeline para o ChatGPT ou importe um ZIP com imagens mapeadas por cena.</p>
      {message && <p role="status" className="mt-1 text-xs font-semibold text-emerald-600">{message}</p>}
      {error && <p role="alert" className="mt-1 text-xs font-semibold text-rose-600">{error}</p>}
    </div>
    <div className="flex shrink-0 flex-wrap gap-2">
      <button type="button" onClick={exportProject} disabled={!props.scenes.length || busy} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"><FileJson className="h-4 w-4" /> Exportar JSON + instruções</button>
      <button type="button" onClick={() => inputRef.current?.click()} disabled={!props.projectId || !props.scenes.length || busy} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{busy ? "A importar…" : "Importar ZIP"}</button>
      <input ref={inputRef} type="file" accept=".zip,application/zip" className="hidden" disabled={busy} onChange={e => { const file = e.currentTarget.files?.[0]; if (file) void importPackage(file); }} />
    </div>
  </section>;
}
