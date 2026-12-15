import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/seo";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: `${SITE_NAME} — Estúdio de Criação de Vídeos com IA`,
    short_name: SITE_NAME,
    description: SITE_DESCRIPTION,
    start_url: "/studio?tab=hybrid",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#F4F6FB",
    theme_color: "#5B4AF4",
    lang: "pt",
    categories: ["video", "photo", "productivity", "utilities"],
    icons: [
      { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      {
        name: "Criar vídeo",
        short_name: "Vídeo",
        description: "Abrir o editor de vídeo do Ohona",
        url: "/studio?tab=hybrid",
        icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Página inicial",
        short_name: "Início",
        description: "Conhecer o Ohona",
        url: "/",
        icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
