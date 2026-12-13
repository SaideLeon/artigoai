import type { Metadata } from "next";
import { FREE_PLAN, SUBSCRIPTION_PLANS, SUBSCRIPTION_FAQS } from "@/lib/pricing";

const rawSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  process.env.APP_URL?.trim() ||
  "https://criador.artificializar.site";

export const SITE_URL = rawSiteUrl.replace(/\/+$/, "");
export const SITE_NAME = "Mulebi";
export const SITE_TITLE = "Mulebi — Criação de Vídeos com IA e Estúdio de Artigos";
export const SITE_DESCRIPTION =
  "Transforme narrações e ideias em vídeos com IA, cenas visuais, legendas sincronizadas e Kinetic Typography. Inclui também um estúdio de criação e publicação de artigos para blogs.";

export const DEFAULT_KEYWORDS = [
  "criação de vídeos com inteligência artificial",
  "transformar narração em vídeo",
  "gerador de vídeos para YouTube",
  "legendas sincronizadas com IA",
  "Ohóna Vídeo",
  "gerador de artigos para blogs",
  "gerador de artigos para blog com ia",
  "criar artigos para blog por voz",
  "artigos com links de referencia",
  "redação de artigos para blogs",
  "artigos com inteligência artificial",
  "pesquisa web automática",
  "exportação html para blogs",
  "auditoria seo para artigos",
  "mulebi",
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
      alt: "Mulebi — Criação de Vídeos com IA",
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
    q: "Quais formas existem para começar um artigo no Mulebi?",
    a: "Você pode começar de quatro jeitos: digitando apenas o título (com sugestão automática de descrição, palavras-chave e tom), colando até 5 URLs de referência como fonte primária, gravando/enviando um áudio para o estúdio organizar suas ideias, ou informando o link do seu blog para descobrir pautas inéditas sem repetir temas já publicados.",
  },
  {
    q: "Como funciona a pesquisa web e a prioridade para meus links?",
    a: "Quando você informa até 5 URLs próprias, o estúdio extrai o conteúdo real dessas páginas e as trata como Fonte Primária. A pesquisa web em tempo real entra como Apoio Secundário, inserindo links contextuais discretos diretamente nas frases do artigo e montando o bloco \"Leia também\" exclusivamente com artigos do seu próprio site.",
  },
  {
    q: "Posso escolher o estilo das imagens e editá-las depois?",
    a: "Sim. Todos os planos — incluindo o Grátis — oferecem 6 estilos visuais em qualidade 1K (Ilustração Editorial, Fotografia Realista, Realismo Cinematográfico, 3D Minimalista, Aquarela e Minimalista Geométrico). No Editor, você visualiza cada imagem, ajusta o prompt visual e regenera individualmente.",
  },
  {
    q: "Como funciona a publicação direta e automática no Blogger e a exportação em HTML?",
    a: "Você pode conectar sua conta Google no estúdio, escolher o blog de destino, ajustar título e marcadores e publicar imediatamente ou como rascunho em 1 clique — ou ativar a Publicação automática no Blogger para enviar cada artigo assim que terminar de gerar. Também oferecemos 2 opções para baixar e 2 para copiar (HTML completo ou apenas as seções <section>) com destaques <strong> limpos.",
  },
  {
    q: "Preciso criar conta ou cadastrar cartão para testar?",
    a: "Não. Visitantes podem testar diretamente em /studio com 2 artigos e até 14 imagens grátis por mês, sem cartão de crédito. Se entrar com Google, seus artigos, favoritos e estatísticas ficam sincronizados na nuvem.",
  },
] as const;

export function buildStructuredDataJsonLd() {
  const allFaqs = [...LANDING_FAQS, ...SUBSCRIPTION_FAQS];

  const offers = [
    {
      "@type": "Offer",
      name: `${SITE_NAME} ${FREE_PLAN.nome}`,
      price: "0",
      priceCurrency: "BRL",
      description: FREE_PLAN.descricao,
      availability: "https://schema.org/InStock",
      url: `${SITE_URL}/#planos`,
    },
    ...SUBSCRIPTION_PLANS.map((plan) => ({
      "@type": "Offer",
      name: `${SITE_NAME} ${plan.nome}`,
      price: plan.precoMensalBrl.toFixed(2),
      priceCurrency: "BRL",
      description: `${plan.artigosMes} artigos para blogs por mês. ${plan.descricao}`,
      availability: "https://schema.org/InStock",
      url: `${SITE_URL}/#planos`,
    })),
  ];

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
        publishingPrinciples: `${SITE_URL}/sobre`,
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
        inLanguage: "pt-BR",
        publisher: {
          "@id": `${SITE_URL}/#organization`,
        },
      },
      {
        "@type": ["SoftwareApplication", "WebApplication"],
        "@id": `${SITE_URL}/#software`,
        name: SITE_NAME,
        url: SITE_URL,
        applicationCategory: "BusinessApplication",
        operatingSystem: "All",
        inLanguage: "pt-BR",
        description: SITE_DESCRIPTION,
        image: `${SITE_URL}/opengraph-image`,
        termsOfService: `${SITE_URL}/termos-de-uso`,
        featureList: [
          "Criação de vídeos a partir de narrações e ideias com cenas visuais geradas por IA",
          "Legendas sincronizadas e destaques em Kinetic Typography",
          "Transferência direta do Estúdio de Áudio para o Ohóna Vídeo",
          "Preparação de vídeos e elementos de apoio para publicação no YouTube",
          "Geração de artigos longos para blogs seção a seção em 5 idiomas",
          "Narração por voz com transcrição e organização automática de pauta",
          "Leitura de até 5 links de referência como Fonte Primária e descoberta de pautas inéditas pelo endereço do blog",
          "Pesquisa web em tempo real com links contextuais discretos e bloco Leia também do próprio site",
          "6 estilos de ilustração 1K por seção com pré-visualização e regeneração no Editor",
          "Auditoria SEO em 5 critérios, 2 opções para baixar e 2 para copiar (HTML completo ou apenas seções <section>) e publicação direta ou automática no Google Blogger",
        ],
        offers: {
          "@type": "AggregateOffer",
          priceCurrency: "BRL",
          lowPrice: "0",
          highPrice: "149.90",
          offerCount: offers.length,
          offers,
        },
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/#faq`,
        mainEntity: allFaqs.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.a,
          },
        })),
      },
    ],
  };

  return JSON.stringify(graph);
}
