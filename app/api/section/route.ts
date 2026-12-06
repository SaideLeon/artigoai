import { NextResponse } from "next/server";
import {
  generateArticleText,
  normalizePlano,
} from "@/lib/ai-providers";
import {
  attachGuestQuotaCookie,
  enforceGenerationQuota,
} from "@/lib/usage-enforcement";
import {
  convertAsterisksToHtmlBold,
  isSafeHttpUrl,
} from "@/lib/sitemap-links";
import { getEstiloImagemConfig } from "@/lib/types";
import {
  pickUserTextProvider,
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";

export const maxDuration = 60;

type RawContextualLink = {
  titulo?: string;
  url?: string;
  origem?: string;
};

export async function POST(req: Request) {
  try {
    const {
      titulo,
      indice,
      secao,
      resumo,
      palavras,
      tom = "Informativo e Didático",
      idioma = "Português (Brasil)",
      palavrasChave = [],
      descricao = "",
      primeiraPessoa = true,
      contextoPesquisa = "",
      contextoPrimario = "",
      narracao = "",
      estiloImagem,
      linksContextuais = [],
      linksJaUsados = [],
      plano: rawPlano,
      sessionKey,
    } = await req.json();

    const styleConfig = getEstiloImagemConfig(estiloImagem);

    const userRuntime = await resolveUserRuntimeKeysForRequest();
    const userTextProvider = pickUserTextProvider(userRuntime);

    const requestedPlano = normalizePlano(rawPlano);
    const quotaDecision = userTextProvider
      ? null
      : await enforceGenerationQuota({
          req,
          requestedPlano,
          action: "article",
          sessionKey: typeof sessionKey === "string" ? sessionKey : undefined,
        });

    if (quotaDecision && !quotaDecision.allowed) {
      return NextResponse.json(
        {
          erro: quotaDecision.error,
          code: quotaDecision.code,
          quota: quotaDecision.snapshot,
        },
        { status: quotaDecision.status }
      );
    }

    const narracaoLimpa =
      typeof narracao === "string" ? narracao.trim().slice(0, 16000) : "";
    const primarioLimpo =
      typeof contextoPrimario === "string" ? contextoPrimario.trim() : "";

    const usedUrlsSet = new Set(
      Array.isArray(linksJaUsados)
        ? linksJaUsados
            .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
            .map((u) => u.trim().replace(/\/+$/, ""))
        : []
    );

    const validContextualLinks = Array.isArray(linksContextuais)
      ? (linksContextuais as RawContextualLink[])
          .filter(
            (item) =>
              item &&
              typeof item.url === "string" &&
              isSafeHttpUrl(item.url) &&
              !usedUrlsSet.has(item.url.trim().replace(/\/+$/, ""))
          )
          .slice(0, 12)
          .map((item) => ({
            titulo:
              typeof item.titulo === "string" && item.titulo.trim()
                ? item.titulo.trim().slice(0, 140)
                : item.url!.trim(),
            url: item.url!.trim(),
            origem: item.origem === "blog" ? "artigo do próprio blog" : "referência",
          }))
      : [];

    const linkingInstructions =
      validContextualLinks.length > 0
        ? `\nLINKAGEM CONTEXTUAL ORGÂNICA E DISCRETA (SEO):
Links disponíveis para citar apenas onde fizer sentido natural nesta secção:
${validContextualLinks
  .map((l, idx) => `${idx + 1}. "${l.titulo}" (${l.origem}) -> ${l.url}`)
  .join("\n")}

Regras de ouro para a linkagem contextual:
- Insere o link diretamente em Markdown por cima da frase que contextualiza aquele assunto, no formato [frase âncora descritiva](URL_EXATA).
- O texto âncora DEVE ser descritivo e fluir naturalmente na leitura (ex.: "como mostramos ao organizar [a rotina de sono do recém-nascido](URL)"), explicando ao leitor o que encontrará na página ligada. NUNCA uses textos genéricos como "clique aqui", "veja mais", "leia aqui" ou URLs soltas no texto.
- Numa frase ou secção pode existir 1 ou 2 links contextuais, OU NENHUM — nunca forces um link se o tema da secção não pedir naturalmente, e não interrompas a fluidez da leitura.
- Dá preferência a links do próprio blog quando aprofundarem ou complementarem um conceito citado no parágrafo.
- NUNCA escrevas expressões como "fonte primária", "apoio secundário", "fontes consultadas" nem cries listas de links no final da secção; os links ficam apenas de forma minimalista e discreta dentro dos parágrafos.
- Usa APENAS URLs exatas da lista acima (nunca inventes links).`
        : `\nNota de estilo: NUNCA escrevas expressões como "fonte primária", "apoio secundário" ou listas de bibliografia dentro do texto corrido.`;

    const extras = [
      descricao ? `Enquadramento geral: ${descricao}.` : "",
      `Tom desejado: ${tom}.`,
      primeiraPessoa
        ? `Perspectiva narrativa: escreve obrigatoriamente em primeira pessoa do singular ("eu", "na minha experiência", "notei", "recomendo"), com voz pessoal e direta.`
        : `Perspectiva narrativa: escreve em terceira pessoa ou forma impessoal, evitando o uso de "eu", "meu" ou "minha".`,
      Array.isArray(palavrasChave) && palavrasChave.length > 0
        ? `Quando fizer sentido, integra naturalmente estas palavras-chave: ${palavrasChave.join(", ")}.`
        : "",
      narracaoLimpa
        ? `\nNarração explicada pelo utilizador (incorpora, melhora e aprofunda os detalhes, ideias, exemplos e história relevantes para esta secção, transformando a fala numa escrita rica e profissional sem perder a essência):\n"""\n${narracaoLimpa}\n"""`
        : "",
      primarioLimpo
        ? `\nBASE DE INFORMAÇÃO FORNECIDA PELO UTILIZADOR (PRIORIDADE MÁXIMA):\nAncora esta secção prioritariamente nos factos, argumentos, exemplos e informações presentes neste material:\n${primarioLimpo}`
        : "",
      contextoPesquisa
        ? `\nInformação pesquisada de apoio (usa apenas factos reais como suporte contextual, sem inventar estatísticas):\n${contextoPesquisa}`
        : "",
      linkingInstructions,
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = `Estás a escrever o artigo "${titulo}" em ${idioma}.
Estrutura completa: ${indice.join(" | ")}.
${extras}
${resumo ? `O que já foi escrito (não repitas):\n${resumo}\n` : ""}
Escreve agora APENAS a secção "${secao.titulo}". Objectivo: ${secao.objetivo}.
Escreve cerca de ${palavras} palavras, em parágrafos corridos separados por linha em branco, sem título e sem listas.
Na última linha, depois do texto, escreve: IMAGEM: <${styleConfig.sectionHint}>`;

    const result = await generateArticleText(prompt, {
      userProvider: userTextProvider,
    });

    const [texto, promptImg] = result.text.split(/\n\s*\**IMAGEM:?\**:?/i);
    const textoNormalizado = convertAsterisksToHtmlBold((texto ?? "").trim());

    const response = NextResponse.json({
      texto: textoNormalizado,
      prompt: (promptImg ?? `Illustration about ${secao.titulo}`).trim(),
      provedor: result.provedor,
      modelo: result.modelo,
      usedOwnKey: Boolean(result.usedOwnKey),
      ...(quotaDecision && quotaDecision.allowed
        ? { quota: quotaDecision.snapshot }
        : {}),
    });
    return attachGuestQuotaCookie(
      response,
      quotaDecision && quotaDecision.allowed
        ? quotaDecision.updatedGuestCookieValue
        : undefined
    );
  } catch (e) {
    return NextResponse.json({ erro: (e as Error).message }, { status: 500 });
  }
}
