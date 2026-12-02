import type { Metadata } from "next";
import { FREE_PLAN, SUBSCRIPTION_PLANS, SUBSCRIPTION_FAQS } from "@/lib/pricing";

const rawSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  process.env.APP_URL?.trim() ||
  "https://criador.artificializar.site";

export const SITE_URL = rawSiteUrl.replace(/\/+$/, "");
export const SITE_NAME = "Artigen";
export const SITE_TITLE = "Artigen — Gerador de Artigos para Blogs com IA";
export const SITE_DESCRIPTION =
  "Gerador de artigos para blogs com IA a partir de título, links primários ou narração por voz. Pesquisa web em tempo real, 6 estilos de imagem, auditoria SEO e HTML limpo.";

export const DEFAULT_KEYWORDS = [
  "gerador de artigos para blogs",
  "gerador de artigos para blog com ia",
  "criar artigos para blog por voz",
  "artigos com links de referencia",
  "redação de artigos para blogs",
  "artigos com inteligência artificial",
  "pesquisa web automática",
  "exportação html para blogs",
  "auditoria seo para artigos",
  "artigen",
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
      alt: "Artigen — Gerador de Artigos para Blogs com IA",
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
    q: "Quais formas existem para começar um artigo no Artigen?",
    a: "Você pode começar de três jeitos: digitando apenas o título (com sugestão automática de descrição, palavras-chave e tom), colando até 5 URLs de referência como fonte primária, ou gravando/enviando um áudio para o estúdio transcrever e organizar suas ideias antes de gerar.",
  },
  {
    q: "Como funciona a pesquisa web e a prioridade para meus links?",
    a: "Quando você informa até 5 URLs próprias, o estúdio extrai o conteúdo real dessas páginas e as trata como Fonte Primária. A pesquisa web em tempo real entra apenas como Apoio Secundário para complementar fatos recentes, exibindo todas as referências ao final.",
  },
  {
    q: "Posso escolher o estilo das imagens e editá-las depois?",
    a: "Sim. Todos os planos — incluindo o Grátis — oferecem 6 estilos visuais em qualidade 1K (Ilustração Editorial, Fotografia Realista, Realismo Cinematográfico, 3D Minimalista, Aquarela e Minimalista Geométrico). No Editor, você visualiza cada imagem, ajusta o prompt visual e regenera individualmente.",
  },
  {
    q: "Posso alternar entre primeira e terceira pessoa e exportar para meu blog?",
    a: "Sim. Você escolhe escrita em primeira ou terceira pessoa, acompanha a auditoria SEO de 5 critérios com cobertura de palavras-chave e pode copiar o texto em Markdown ou baixar um arquivo HTML limpo com imagens e fontes consultadas.",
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
          "Geração de artigos longos para blogs seção a seção em 5 idiomas",
          "Narração por voz com transcrição e organização automática de pauta",
          "Leitura de até 5 links de referência como Fonte Primária",
          "Pesquisa web automática em tempo real com fontes citadas",
          "6 estilos de ilustração 1K por seção com pré-visualização e regeneração no Editor",
          "Auditoria SEO em 5 critérios e exportação em HTML limpo para CMS e blogs",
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
