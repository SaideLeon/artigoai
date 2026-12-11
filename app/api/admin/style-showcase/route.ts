import { NextResponse } from "next/server";
import { generateImageWithProvider } from "@/lib/image-generation";
import { requireSupremeAdmin } from "@/lib/partners-server";
import {
  DEFAULT_STYLE_SHOWCASE_PROMPTS,
  listStyleShowcaseImages,
  persistStyleShowcaseImage,
  removeStyleShowcaseImage,
  sanitizeScenePrompt,
} from "@/lib/style-showcase";
import {
  ESTILOS_IMAGEM,
  getEstiloImagemConfig,
  isValidEstiloImagemId,
} from "@/lib/types";

export const maxDuration = 60;

export async function GET() {
  const auth = await requireSupremeAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { erro: auth.error },
      { status: auth.status }
    );
  }

  try {
    const { items, migrationPending } = await listStyleShowcaseImages(
      auth.admin
    );
    return NextResponse.json(
      {
        items,
        savedCount: items.length,
        totalStyles: ESTILOS_IMAGEM.length,
        migrationPending,
        defaultPrompts: DEFAULT_STYLE_SHOWCASE_PROMPTS,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Falha ao carregar imagens dos estilos visuais.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireSupremeAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { erro: auth.error },
      { status: auth.status }
    );
  }

  try {
    const body = (await req.json()) as {
      styleId?: unknown;
      customPrompt?: unknown;
    };

    if (!isValidEstiloImagemId(body.styleId)) {
      return NextResponse.json(
        { erro: "Identificador de estilo visual inválido." },
        { status: 400 }
      );
    }

    const styleConfig = getEstiloImagemConfig(body.styleId);
    const scenePrompt = sanitizeScenePrompt(body.styleId, body.customPrompt);
    const fullPrompt = `${styleConfig.promptPrefix}${scenePrompt}`;

    const generated = await generateImageWithProvider(fullPrompt);
    const savedItem = await persistStyleShowcaseImage({
      admin: auth.admin,
      styleId: body.styleId,
      rawImagePayload: generated.url,
      promptUsed: scenePrompt,
      generatedBy: auth.user.email ?? auth.user.id,
      width: generated.width,
      height: generated.height,
      modelo: generated.modelo,
    });

    const { items, migrationPending } = await listStyleShowcaseImages(
      auth.admin
    );
    const hasInlineDataUrls = items.some((entry) =>
      entry.imageUrl.startsWith("data:")
    );

    return NextResponse.json(
      {
        ok: true,
        item: savedItem,
        ...(hasInlineDataUrls ? {} : { items }),
        savedCount: items.length,
        totalStyles: ESTILOS_IMAGEM.length,
        migrationPending,
        message: `Imagem do estilo "${styleConfig.label}" gerada e salva no banco com sucesso.`,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Erro ao gerar e salvar imagem do estilo visual.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const auth = await requireSupremeAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { erro: auth.error },
      { status: auth.status }
    );
  }

  try {
    const url = new URL(req.url);
    let styleId: unknown = url.searchParams.get("styleId");
    if (!styleId) {
      const body = (await req.json().catch(() => null)) as {
        styleId?: unknown;
      } | null;
      styleId = body?.styleId;
    }

    if (!isValidEstiloImagemId(styleId)) {
      return NextResponse.json(
        { erro: "Identificador de estilo visual inválido." },
        { status: 400 }
      );
    }

    await removeStyleShowcaseImage({
      admin: auth.admin,
      styleId,
    });

    const { items, migrationPending } = await listStyleShowcaseImages(
      auth.admin
    );

    return NextResponse.json(
      {
        ok: true,
        items,
        savedCount: items.length,
        totalStyles: ESTILOS_IMAGEM.length,
        migrationPending,
        message: "Imagem removida da vitrine com sucesso.",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Erro ao remover imagem do estilo visual.",
      },
      { status: 500 }
    );
  }
}
