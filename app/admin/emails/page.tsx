import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";

export const metadata: Metadata = {
  title: "Caixa de E-mail Administrativa — Artigen",
  description:
    "Gerencie e responda e-mails recebidos de clientes diretamente na plataforma Artigen.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminEmailsPage() {
  return <AdminDashboard initialSection="emails" />;
}
