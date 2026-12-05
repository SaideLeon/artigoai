import type { Metadata } from "next";
import Link from "next/link";
import LegalPageLayout, {
  type LegalSectionAnchor,
} from "@/components/LegalPageLayout";
import { SITE_NAME, SITE_URL } from "@/lib/seo";

const PAGE_PATH = "/privacidade";
const PAGE_TITLE = "Política de Privacidade e LGPD";
const PAGE_DESCRIPTION =
  "Saiba como o Mulebi coleta, protege, armazena e exclui dados pessoais — incluindo autenticação Google e integração opcional com o Google Blogger — em conformidade com a LGPD (Lei nº 13.709/2018) e a Política de Dados de Usuário dos Serviços da API do Google.";

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: PAGE_PATH },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: `${SITE_URL}${PAGE_PATH}`,
    siteName: SITE_NAME,
    title: `${PAGE_TITLE} — ${SITE_NAME}`,
    description: PAGE_DESCRIPTION,
  },
  twitter: {
    card: "summary",
    title: `${PAGE_TITLE} — ${SITE_NAME}`,
    description: PAGE_DESCRIPTION,
  },
};

const SECTIONS: LegalSectionAnchor[] = [
  { id: "compromisso", title: "1. Compromisso com a LGPD" },
  { id: "dados-coletados", title: "2. Dados pessoais coletados" },
  { id: "finalidade", title: "3. Finalidade e bases legais" },
  { id: "google-blogger-api", title: "4. APIs do Google e Google Blogger" },
  { id: "voz-ia", title: "5. Áudio, narração e modelos de IA" },
  { id: "compartilhamento", title: "6. Operadores e compartilhamento" },
  { id: "seguranca", title: "7. Segurança e retenção de dados" },
  { id: "direitos", title: "8. Seus direitos como titular" },
  { id: "contato-dpo", title: "9. Contato do Encarregado (DPO)" },
];

export default function PrivacidadePage() {
  return (
    <LegalPageLayout
      currentPath={PAGE_PATH}
      badge="Privacidade e LGPD"
      title={PAGE_TITLE}
      subtitle={PAGE_DESCRIPTION}
      lastUpdated="5 de dezembro de 2026"
      sections={SECTIONS}
    >
      <section id="compromisso" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          1. Compromisso com a LGPD
        </h2>
        <p>
          O <strong>Mulebi</strong> (<code>criador.artificializar.site</code>)
          trata os dados pessoais de seus usuários com rigor técnico e
          transparência, em plena conformidade com a{" "}
          <strong>
            Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018 — LGPD)
          </strong>
          . Não vendemos, alugamos ou comercializamos informações pessoais ou
          artigos produzidos na plataforma para terceiros.
        </p>
      </section>

      <section id="dados-coletados" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          2. Dados pessoais coletados
        </h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Dados de autenticação (Google OAuth / Supabase):</strong>{" "}
            nome completo, endereço de e-mail, identificador único de usuário e
            foto de perfil fornecidos pela sua conta Google ao optar pelo login.
          </li>
          <li>
            <strong>
              Conexão opcional com o Google Blogger (OAuth 2.0):
            </strong>{" "}
            caso você escolha conectar seu blog, armazenamos de forma cifrada no
            servidor o token de atualização (<code>refresh_token</code>) e o
            identificador/nome do blog selecionado (<code>blog_id</code> e{" "}
            <code>blog_name</code>) exclusivamente para listar seus blogs e
            publicar postagens ou rascunhos solicitados por você.
          </li>
          <li>
            <strong>Conteúdo editorial produzido:</strong> temas, palavras-chave,
            links de referência, artigos gerados, favoritos e imagens vinculadas
            à sua biblioteca na nuvem (ou armazenadas apenas localmente no
            navegador caso utilize o estúdio sem login).
          </li>
          <li>
            <strong>Dados de faturamento e assinatura (Cakto):</strong> status
            da assinatura, plano contratado, método de pagamento utilizado (Pix,
            Cartão ou Boleto) e identificador do pedido. Dados sensíveis de
            cartão de crédito são processados exclusivamente pela Cakto e nunca
            trafegam nem são armazenados em nossos servidores.
          </li>
          <li>
            <strong>Registros técnicos essenciais:</strong> endereço IP e logs
            mínimos de requisição estritamente necessários para segurança,
            prevenção a fraudes e validação de webhooks.
          </li>
          <li>
            <strong>
              Cookie de indicação de parceiros (<code>mulebi_ref</code>):
            </strong>{" "}
            quando você acessa o site por um link de parceiro (
            <code>?ref=CODIGO</code>), armazenamos um cookie seguro (
            <code>HttpOnly</code>, <code>SameSite=Lax</code>) válido por 60 dias
            para atribuir exclusivamente novos cadastros ao parceiro indicador.
            A contagem de cliques nos links é registrada apenas de forma
            agregada por dia, sem armazenar dados pessoais do visitante.
          </li>
        </ul>
      </section>

      <section id="finalidade" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          3. Finalidade e bases legais
        </h2>
        <p>Tratamos seus dados com base nos incisos do Art. 7º da LGPD:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Execução de contrato e consentimento do usuário:</strong>{" "}
            autenticar sua sessão, sincronizar seus artigos, gerenciar cotas
            mensais, liberar assinaturas contratadas via Pix/Cartão e publicar
            artigos no Google Blogger quando autorizado por você.
          </li>
          <li>
            <strong>Cumprimento de obrigação legal:</strong> manutenção de
            registros fiscais, de cobrança e logs mínimos previstos no Marco
            Civil da Internet.
          </li>
          <li>
            <strong>Legítimo interesse e prevenção a fraudes:</strong> proteção
            das rotas de API contra abusos automatizados e verificação da
            titularidade dos pedidos de pagamento.
          </li>
        </ul>
      </section>

      <section id="google-blogger-api" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          4. APIs do Google e Integração com o Google Blogger
        </h2>
        <p>
          O Mulebi utiliza serviços OAuth do Google para autenticação de conta e,
          de forma totalmente opcional, o escopo da{" "}
          <strong>API do Google Blogger</strong> (
          <code>https://www.googleapis.com/auth/blogger</code>) para conectar o
          blog do usuário ao estúdio editorial.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Dados do Google acessados e finalidade única:</strong>{" "}
            acessamos exclusivamente a lista de blogs do Google Blogger
            vinculados à sua conta (identificador e nome do blog) e enviamos as
            postagens ou rascunhos HTML criados por você quando clicar em{" "}
            <strong>Publicar no Blogger</strong> ou ativar o modo de{" "}
            <strong>Publicação automática</strong>. Não lemos, copiamos nem
            excluímos comentários, dados de leitores ou informações de outros
            serviços Google.
          </li>
          <li>
            <strong>Armazenamento cifrado e sigilo:</strong> o token OAuth
            necessário para publicar em seu nome é criptografado em repouso no
            servidor (AES-256-GCM) e nunca é exposto ao navegador nem
            compartilhado com terceiros.
          </li>
          <li>
            <strong>
              Uso Limitado (Google API Services User Data Policy):
            </strong>{" "}
            o uso e a transferência pelo Mulebi de informações recebidas das
            APIs do Google obedecem integralmente à{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-indigo-600 underline underline-offset-2 dark:text-indigo-400"
            >
              Google API Services User Data Policy
            </a>
            , incluindo os requisitos de{" "}
            <strong>Uso Limitado (Limited Use)</strong>. Não utilizamos dados
            obtidos por APIs do Google para publicidade, comercialização ou
            treinamento de modelos generalizados de Inteligência Artificial.
          </li>
          <li>
            <strong>Revogação e exclusão imediata:</strong> você pode encerrar a
            ligação a qualquer momento clicando em <strong>Desconectar</strong>{" "}
            nas Configurações do estúdio ou na janela de publicação do Blogger
            (o que remove imediatamente o token armazenado nos nossos
            servidores), bem como revogar a permissão diretamente nas{" "}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-indigo-600 underline underline-offset-2 dark:text-indigo-400"
            >
              permissões da sua Conta Google
            </a>
            .
          </li>
        </ul>
      </section>

      <section id="voz-ia" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          5. Áudio, narração e modelos de IA
        </h2>
        <p>
          Quando você utiliza a função <strong>Narrar Artigo por Voz</strong>{" "}
          com o mascote Mulébi, o acesso ao microfone ocorre apenas mediante sua
          autorização explícita no navegador. O áudio gravado é enviado em conexão
          criptografada apenas para transcrição em tempo real (via Groq Whisper)
          e organização do rascunho —{" "}
          <strong>
            não armazenamos arquivos de gravação de voz após a transcrição
          </strong>
          .
        </p>
      </section>

      <section id="compartilhamento" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          6. Operadores e compartilhamento
        </h2>
        <p>
          Para viabilizar o funcionamento técnico do serviço, dados estritamente
          necessários são processados pelos seguintes operadores sob padrões de
          segurança adequados:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Supabase:</strong> autenticação Google OAuth, banco de dados
            PostgreSQL com políticas de isolamento por linha (RLS) e
            armazenamento das imagens dos seus artigos.
          </li>
          <li>
            <strong>Google Blogger API (quando conectado pelo usuário):</strong>{" "}
            envio exclusivo dos posts, títulos, tags e imagens autorizados por
            você para o blog escolhido.
          </li>
          <li>
            <strong>Cakto:</strong> intermediação de pagamentos via Pix, Cartão
            de Crédito e Boleto e gestão de assinaturas.
          </li>
          <li>
            <strong>Provedores de IA sob demanda:</strong> processamento dos
            prompts editoriais para geração de texto, pesquisa web, transcrição
            e ilustrações conforme o plano selecionado.
          </li>
        </ul>
      </section>

      <section id="seguranca" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          7. Segurança e retenção de dados
        </h2>
        <p>
          Adotamos criptografia em trânsito (HTTPS/TLS), criptografia em repouso
          para tokens OAuth (AES-256-GCM), cabeçalhos de segurança HTTP (
          <code>Content-Security-Policy</code>,{" "}
          <code>X-Content-Type-Options</code>, <code>Referrer-Policy</code>),
          chaves de API restritas ao servidor e validação criptográfica em
          webhooks e links de pagamento. Os artigos ficam armazenados enquanto
          sua conta estiver ativa ou até que você opte por excluí-los no
          estúdio.
        </p>
      </section>

      <section id="direitos" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          8. Seus direitos como titular (Art. 18 da LGPD)
        </h2>
        <p>Você pode solicitar a qualquer momento:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Confirmação da existência de tratamento e acesso aos seus dados;
          </li>
          <li>Correção de dados incompletos, inexatos ou desatualizados;</li>
          <li>
            Exportação dos seus artigos em HTML ou eliminação definitiva do seu
            histórico, da conexão com o Google Blogger e da sua conta no
            Supabase;
          </li>
          <li>
            Revogação de consentimento e informações sobre compartilhamento com
            operadores.
          </li>
        </ul>
      </section>

      <section id="contato-dpo" className="scroll-mt-24 space-y-3">
        <h2 className="text-xl font-bold text-slate-950 dark:text-white">
          9. Contato do Encarregado (DPO)
        </h2>
        <p>
          Para exercer qualquer direito previsto na LGPD ou esclarecer dúvidas
          sobre privacidade e integração Google, entre em contato pelo e-mail{" "}
          <a
            href="mailto:contato@artificializar.site"
            className="font-semibold text-indigo-600 underline underline-offset-2 dark:text-indigo-400"
          >
            contato@artificializar.site
          </a>{" "}
          ou através do{" "}
          <Link
            href="/#contato"
            className="font-semibold text-indigo-600 underline underline-offset-2 dark:text-indigo-400"
          >
            formulário oficial de atendimento
          </Link>
          . Responderemos dentro do prazo legal.
        </p>
      </section>
    </LegalPageLayout>
  );
}
