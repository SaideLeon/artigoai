import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";

export const metadata: Metadata = {
  title: "Usuários & Uso Ilimitado — Admin Mulebi",
  description:
    "Selecione utilizadores e conceda uso ilimitado de todos os planos no Mulebi.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminUsersPage() {
  return <AdminDashboard initialSection="usuarios" />;
}
