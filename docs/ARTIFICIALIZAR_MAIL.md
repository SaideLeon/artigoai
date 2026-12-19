# Artificializar Mail — primeira implementação

O módulo utiliza o serviço de e-mail já integrado no projeto (Resend). Não cria uma conta SMTP/IMAP externa por utilizador: cada endereço é uma identidade individual sob o domínio verificado, e a aplicação mantém uma caixa persistente e isolada por utilizador no Supabase.

## O que já está implementado no código

- Criação de até 3 endereços por utilizador, com validação e unicidade global.
- Separação por proprietário (owner_id) e políticas RLS.
- Receção: o webhook existente POST /api/webhooks/resend encaminha mensagens recebidas para todas as caixas ativas incluídas nos destinatários.
- Envio para destinatários externos, com endereço From correspondente à caixa escolhida.
- Pastas Entrada, Enviados, Com estrela, Arquivo e Lixeira.
- Pesquisa, paginação inicial, marcação de leitura, estrela, arquivo e lixeira.
- Limite inicial de 50 envios por utilizador/dia.
- Interface em /mail, acessível pela navegação principal.

## Migrations Supabase

Aplicar pela ordem:
1. supabase/30_artificializar_mail.sql
2. supabase/31_artificializar_mail_policies.sql
3. supabase/32_artificializar_mail_limits.sql

As migrations devem ser executadas no projeto Supabase ligado à aplicação.

## Configuração Resend

A aplicação reutiliza RESEND_API_KEY, EMAIL_FROM e RESEND_WEBHOOK_SECRET já utilizados pelo envio e receção existentes.

No painel do fornecedor, confirmar:
- Domínio artificializar.site verificado para envio.
- Receção/inbound ativa para o domínio e registos MX correspondentes.
- Webhook para o evento email.received apontado para https://criador.artificializar.site/api/webhooks/resend.
- Segredo do webhook igual a RESEND_WEBHOOK_SECRET na Vercel.

A chave do fornecedor e a service-role do Supabase permanecem exclusivamente no servidor.

## Limitações desta primeira entrega

- As mensagens são persistidas e apresentadas pelo painel; isto não provisiona caixas IMAP/POP3 externas nem oferece acesso por clientes de e-mail tradicionais.
- Anexos recebidos são guardados como metadados nesta fase; download/armazenamento seguro de ficheiros ainda precisa de ser implementado.
- O compositor envia texto e HTML simples; anexos no envio, rascunhos persistentes, encaminhamento, responder a todos e visualização HTML isolada ainda não estão concluídos.
- A lista atualiza automaticamente por polling a cada 30 segundos enquanto o painel está aberto; subscrição Supabase Realtime/push e sincronização em segundo plano ainda precisam de ser ligadas.
- O painel administrativo de quotas, suspensão e auditoria de caixas ainda não está incluído.

## Endpoints

- GET/POST /api/mailboxes
- GET/PATCH /api/mail/messages
- POST /api/mail/send
- POST /api/webhooks/resend (webhook existente, agora também distribui mensagens às caixas pessoais)

Antes de anunciar o serviço como completo, executar testes reais de envio para Gmail/Outlook e receção externa para duas caixas diferentes, incluindo isolamento entre utilizadores e duplicação de webhooks.
