import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";

export const metadata: Metadata = {
  title: "Central Administrativa — Artigen",
  description:
    "Painel unificado do administrador para gerir Prospecção, Roteiros YouTube, E-mails e Parceiros no Artigen.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminHubPage() {
  return <AdminDashboard initialSection="prospeccao" />;
}
