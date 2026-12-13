import type { Metadata } from "next";
import ArticleStudioApp from "@/components/ArticleStudioApp";
import { DEFAULT_OPEN_GRAPH, DEFAULT_TWITTER, SITE_URL } from "@/lib/seo";

const STUDIO_TITLE = "Estúdio de Vídeo e Conteúdo com IA";
const STUDIO_DESCRIPTION =
  "Crie vídeos a partir de narrações com cenas visuais geradas por IA, legendas sincronizadas e Kinetic Typography. O estúdio de artigos continua disponível.";

export const metadata: Metadata = {
  title: STUDIO_TITLE,
  description: STUDIO_DESCRIPTION,
  alternates: {
    canonical: "/studio",
  },
  openGraph: {
    ...DEFAULT_OPEN_GRAPH,
    title: `${STUDIO_TITLE} — Mulebi`,
    description: STUDIO_DESCRIPTION,
    url: `${SITE_URL}/studio`,
  },
  twitter: {
    ...DEFAULT_TWITTER,
    title: `${STUDIO_TITLE} — Mulebi`,
    description: STUDIO_DESCRIPTION,
  },
};

export default function StudioPage() {
  return <ArticleStudioApp />;
}
