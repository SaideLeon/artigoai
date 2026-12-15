import type { Metadata } from "next";
import Link from "next/link";
import LegalPageLayout, { type LegalSectionAnchor } from "@/components/LegalPageLayout";
import { SITE_NAME, SITE_URL } from "@/lib/seo";

const PAGE_PATH = "/sobre";
const PAGE_TITLE = "Sobre o Ohona — Estúdio de Criação de Vídeos";
const PAGE_DESCRIPTION =
  "Conheça o Ohona, um estúdio audiovisual que transforma ideias e narrações em projetos de vídeo com cenas, imagens, legendas e edição assistida por inteligência artificial.";

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: PAGE_PATH },
  openGraph: {
    type: "website", locale: "pt_BR", url: `${SITE_URL}${PAGE_PATH}`,
    siteName: SITE_NAME, title: `${PAGE_TITLE} — ${SITE_NAME}`, description: PAGE_DESCRIPTION,
  },
  twitter: { card: "summary", title: `${PAGE_TITLE} — ${SITE_NAME}`, description: PAGE_DESCRIPTION },
};

const SECTIONS: LegalSectionAnchor[] = [
  { id: "quem-somos", title: "1. O que é o Ohona" },
  { id: "criacao", title: "2. Como funciona a criação de vídeo" },
  { id: "controlo", title: "3. Controlo e transparência" },
  { id: "recursos", title: "4. Funcionalidades complementares" },
  { id: "canais", title: "5. Contacto e confiança" },
];

export default function SobrePage() {
  return (
    <LegalPageLayout currentPath={PAGE_PATH} badge="Sobre o Ohona"
      title={PAGE_TITLE} subtitle={PAGE_DESCRIPTION}
      lastUpdated="15 de dezembro de 2026" sections={SECTIONS}>
      <section id="quem-somos" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">1. O que é o Ohona</h2>
        <p>
          O <strong>Ohona</strong> é um estúdio de criação audiovisual concebido para ajudar
          criadores a transformar ideias, narrações e áudio sincronizado em projetos de vídeo
          organizados. O foco principal é facilitar o percurso entre a mensagem que o criador
          quer transmitir e uma sequência visual que possa rever e editar.
        </p>
      </section>
      <section id="criacao" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">2. Como funciona a criação de vídeo</h2>
        <p>
          O utilizador pode preparar a narração no Estúdio de Áudio ou importar áudio e
          transcrição compatível. O sistema organiza a transcrição em blocos temporais e
          solicita o planeamento visual por partes. As cenas concluídas são guardadas
          progressivamente, permitindo acompanhar o trabalho e recuperar blocos que falhem.
        </p>
        <p>
          Depois do planeamento, o projeto reúne cenas, imagens, legendas e elementos
          audiovisuais no editor. O utilizador pode rever e ajustar o resultado antes de
          o utilizar. A IA apoia o processo; não substitui a revisão criativa.
        </p>
      </section>
      <section id="controlo" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">3. Controlo e transparência</h2>
        <p>
          O estúdio apresenta etapas e progresso para que o utilizador compreenda o que
          está a acontecer durante a criação e a recuperação de projetos. Algumas integrações
          permitem utilizar chaves de API próprias. A disponibilidade, os limites e eventuais
          custos dessas integrações dependem dos fornecedores escolhidos.
        </p>
        <p>
          Os projetos guardados dependem da autenticação, das permissões da conta e das
          configurações de armazenamento. As credenciais de API não devem ser partilhadas
          nem expostas em conteúdos públicos.
        </p>
      </section>
      <section id="recursos" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">4. Funcionalidades complementares</h2>
        <p>
          A plataforma mantém uma ferramenta de criação de artigos como recurso complementar.
          Essa funcionalidade continua disponível onde estiver habilitada, mas não define
          o posicionamento principal do Ohona, que está centrado na criação audiovisual.
        </p>
      </section>
      <section id="canais" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">5. Contacto e confiança</h2>
        <p>
          Para suporte técnico, questões comerciais ou solicitações relacionadas com a conta,
          utiliza o <Link href="/#contato" className="font-semibold text-indigo-600 underline dark:text-indigo-400">formulário de contacto</Link>
          {" "}ou escreve para <a href="mailto:contato@artificializar.site"
          className="font-semibold text-indigo-600 underline dark:text-indigo-400">contato@artificializar.site</a>.
          Consulta também os <Link href="/termos-de-uso" className="font-semibold text-indigo-600 underline dark:text-indigo-400">Termos de Uso</Link>
          {" "}e a <Link href="/privacidade" className="font-semibold text-indigo-600 underline dark:text-indigo-400">Política de Privacidade</Link>.
        </p>
      </section>
    </LegalPageLayout>
  );
}
