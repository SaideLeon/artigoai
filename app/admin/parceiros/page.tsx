import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";

export const metadata: Metadata = {
  title: "Administração de Parceiros — Artigen",
  description:
    "Gerencie convites, parceiros, comissões e exportação financeira no Artigen.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminPartnersPage() {
  return <AdminDashboard initialSection="parceiros" />;
}
