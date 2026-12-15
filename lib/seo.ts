import type { Metadata } from "next";

const rawSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  process.env.APP_URL?.trim() ||
  "https://criador.artificializar.site";

export const SITE_URL = rawSiteUrl.replace(/\/+$/, "");
export const SITE_NAME = "Ohona";
export const SITE_TITLE = "Ohona — Criação de Vídeos com Inteligência Artificial";
export const SITE_DESCRIPTION =
  "Transforma ideias, narrações e áudio sincronizado em projetos de vídeo com cenas visuais planeadas por IA, imagens, legendas, movimentos e edição num estúdio integrado.";

export const DEFAULT_KEYWORDS = [
  "Ohona",
  "Ohona Vídeo",
  "criação de vídeos com inteligência artificial",
  "transformar narração em vídeo",
  "gerador de vídeos para YouTube",
  "planeamento de cenas com IA",
  "legendas sincronizadas",
  "edição de vídeo com inteligência artificial",
  "geração de imagens para vídeos",
  "Kinetic Typography",
  "estúdio de áudio e vídeo",
  "projetos de vídeo com IA",
];

export const DEFAULT_OPEN_GRAPH: NonNullable<Metadata["openGraph"]> = {
  type: "website",
  locale: "pt_BR",
  url: SITE_URL,
  siteName: SITE_NAME,
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  images: [
    {
      url: "/opengraph-image",
      width: 1200,
      height: 630,
      alt: "Ohona — Estúdio de criação de vídeos com IA",
    },
  ],
};

export const DEFAULT_TWITTER: NonNullable<Metadata["twitter"]> = {
  card: "summary_large_image",
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  images: ["/twitter-image"],
};

export const LANDING_FAQS = [
  {
    q: "O que é o Ohona?",
    a: "Ohona é um estúdio de criação audiovisual que ajuda a transformar ideias, narrações e áudio sincronizado em projetos de vídeo com cenas visuais, imagens, legendas e recursos de edição.",
  },
  {
    q: "Como começo um projeto de vídeo?",
    a: "Podes preparar a narração no Estúdio de Áudio e encaminhá-la para o editor, ou iniciar um projeto com um áudio e uma transcrição compatível. O editor organiza o material para o planeamento visual.",
  },
  {
    q: "Como funciona o planeamento visual por IA?",
    a: "A narração é dividida em blocos temporais. Cada bloco é analisado individualmente, e as cenas concluídas são guardadas para que o progresso possa ser acompanhado e retomado quando necessário.",
  },
  {
    q: "Posso acompanhar o progresso da criação?",
    a: "Sim. O estúdio apresenta as etapas em execução, os blocos concluídos, o bloco atual e os itens pendentes. Também apresenta o progresso durante a recuperação de projetos guardados.",
  },
  {
    q: "O Ohona gera o vídeo final automaticamente?",
    a: "O Ohona prepara e organiza cenas, imagens, áudio, legendas e elementos visuais no editor. O utilizador continua a poder rever e ajustar o projeto antes de exportar ou utilizar o resultado.",
  },
  {
    q: "Preciso de fornecer as minhas próprias chaves de IA?",
    a: "Algumas integrações do estúdio permitem utilizar as tuas próprias chaves de API. A disponibilidade de modelos depende do fornecedor, da configuração e da compatibilidade do modelo escolhido.",
  },
  {
    q: "A ferramenta de criação de artigos continua disponível?",
    a: "Sim. A criação de artigos continua disponível como funcionalidade complementar do ecossistema, mas o produto e a experiência principal estão agora centrados na criação e edição de vídeos.",
  },
] as const;

export function buildStructuredDataJsonLd() {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: SITE_NAME,
        url: SITE_URL,
        logo: {
          "@type": "ImageObject",
          url: `${SITE_URL}/icon.svg`,
        },
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "customer support",
          email: "contato@artificializar.site",
          url: `${SITE_URL}/#contato`,
          availableLanguage: ["Portuguese"],
        },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: "pt",
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": ["SoftwareApplication", "WebApplication"],
        "@id": `${SITE_URL}/#software`,
        name: SITE_NAME,
        url: SITE_URL,
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Web",
        inLanguage: "pt",
        description: SITE_DESCRIPTION,
        image: `${SITE_URL}/opengraph-image`,
        featureList: [
          "Preparação de projetos audiovisuais a partir de narrações e áudio sincronizado",
          "Planeamento de cenas por IA em blocos temporais com progresso e retoma",
          "Geração e organização de imagens para acompanhar a narrativa",
          "Legendas sincronizadas com timestamps",
          "Kinetic Typography para destacar ideias e frases",
          "Editor visual com controlo de cenas, movimentos, efeitos e trilha sonora",
          "Armazenamento e recuperação de projetos de vídeo",
          "Estúdio de áudio integrado",
          "Ferramenta complementar de criação de artigos",
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/#faq`,
        mainEntity: LANDING_FAQS.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };

  return JSON.stringify(graph);
}
