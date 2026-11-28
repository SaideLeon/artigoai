import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";

export const metadata: Metadata = {
  title: "Prospecção Inteligente Administrativa — Artigen",
  description:
    "Descoberta discriminada de potenciais clientes na web e convites personalizados com Gemini no Artigen.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminProspectingPage() {
  return <AdminDashboard initialSection="prospeccao" />;
}
