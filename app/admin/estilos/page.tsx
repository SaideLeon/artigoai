import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";

export const metadata: Metadata = {
  title: "Estilos Visuais da Landing — Admin Mulebi",
  description:
    "Gere e guarde no banco as imagens de demonstração dos 6 estilos visuais exibidos na landing page do Mulebi.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminStyleShowcasePage() {
  return <AdminDashboard initialSection="estilos" />;
}
