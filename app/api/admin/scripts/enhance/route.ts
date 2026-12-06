import { NextRequest, NextResponse } from "next/server";
import {
  enhanceAdminScript,
  type GeneratedYoutubeScript,
  type ScriptEnhanceAction,
} from "@/lib/admin-scripts";
import { requireSupremeAdmin } from "@/lib/partners-server";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireSupremeAdmin();
  if (!auth.ok) {
    return NextResponse.json({ erro: auth.error }, { status: auth.status });
  }

  let body: {
    script?: unknown;
    acao?: unknown;
    acrescimoTexto?: unknown;
  } = {};

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { erro: "Corpo JSON inválido." },
      { status: 400 }
    );
  }

  const script = body.script as Partial<GeneratedYoutubeScript> | undefined;
  if (
    !script ||
    typeof script.textoNarracaoPuro !== "string" ||
    script.textoNarracaoPuro.trim().length < 5
  ) {
    return NextResponse.json(
      { erro: "Envie um roteiro válido para melhorar ou acrescentar conteúdo." },
      { status: 400 }
    );
  }

  const acao: ScriptEnhanceAction =
    body.acao === "acrescentar" ? "acrescentar" : "melhorar";
  const acrescimoTexto =
    typeof body.acrescimoTexto === "string" ? body.acrescimoTexto.trim() : "";

  if (acao === "acrescentar" && acrescimoTexto.length < 3) {
    return NextResponse.json(
      { erro: "Informe ou dite o conteúdo que deseja acrescentar ao roteiro." },
      { status: 400 }
    );
  }

  try {
    const normalizedScript: GeneratedYoutubeScript = {
      id: typeof script.id === "string" ? script.id : `scr_${Date.now()}`,
      modo:
        script.modo === "curso_modulo" || script.modo === "ditado_livre"
          ? script.modo
          : "video_leads",
      numeroModulo:
        typeof script.numeroModulo === "number"
          ? script.numeroModulo
          : undefined,
      tituloModulo:
        typeof script.tituloModulo === "string" && script.tituloModulo.trim()
          ? script.tituloModulo.trim()
          : "Roteiro Mulebi",
      resumoAula:
        typeof script.resumoAula === "string" ? script.resumoAula : "",
      hookInicial:
        typeof script.hookInicial === "string" ? script.hookInicial : "",
      cenasGravacao: Array.isArray(script.cenasGravacao)
        ? script.cenasGravacao
        : [],
      textoNarracaoPuro: script.textoNarracaoPuro,
      titulosYoutube: Array.isArray(script.titulosYoutube)
        ? script.titulosYoutube
        : [],
      descricaoYoutube:
        typeof script.descricaoYoutube === "string"
          ? script.descricaoYoutube
          : "",
      comentarioFixado:
        typeof script.comentarioFixado === "string"
          ? script.comentarioFixado
          : "",
      tagsYoutube: Array.isArray(script.tagsYoutube) ? script.tagsYoutube : [],
      idioma:
        typeof script.idioma === "string" && script.idioma.trim()
          ? script.idioma
          : "Português (Brasil)",
      duracao:
        script.duracao === "short_60s" || script.duracao === "completo_8_12m"
          ? script.duracao
          : "direto_3_5m",
      criadoEm:
        typeof script.criadoEm === "string"
          ? script.criadoEm
          : new Date().toISOString(),
      modeloTexto:
        typeof script.modeloTexto === "string" ? script.modeloTexto : undefined,
    };

    const updated = await enhanceAdminScript({
      script: normalizedScript,
      acao,
      acrescimoTexto,
    });

    return NextResponse.json({
      ok: true,
      script: updated,
    });
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Não foi possível melhorar ou acrescentar ao roteiro.",
      },
      { status: 500 }
    );
  }
}
