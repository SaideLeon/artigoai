import type { Metadata } from "next";
import MailWorkspace from "@/components/MailWorkspace";

export const metadata: Metadata = {
  title: "Artificializar Mail",
  description: "Crie e gira os seus endereços de e-mail artificializar.site.",
  robots: { index: false, follow: false },
};

export default function MailPage() {
  return <MailWorkspace />;
}
