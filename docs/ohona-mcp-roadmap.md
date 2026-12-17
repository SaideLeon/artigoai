# Ohona MCP — Plano de desenvolvimento e continuidade

> Documento de referência obrigatório para qualquer continuação do trabalho MCP da Ohona.
> Última atualização: 2026-12-17
> Repositório: `SaideLeon/artigoai`
> Branch inicial: `feat/ohona-mcp-foundation`
> Base inicial: `main` em `f0a74911a4adf00f8f1c9b04bfeab26ec0185647`

## 1. Objetivo e princípios inegociáveis

Construir uma integração MCP que permita ao ChatGPT, enquanto supervisor externo durante o desenvolvimento, consultar e avaliar as produções reais guardadas na Ohona.

O ChatGPT/MCP **não será o diretor criativo permanente**, não será um chatbot interno e não será uma dependência do serviço comercial. A direção interna da Ohona deverá operar autonomamente em produção.

Princípios:
- Reutilizar os dados e mecanismos existentes; evitar duplicação.
- Começar com ferramentas MCP estritamente read-only.
- Acesso exclusivo a administrador/superadministrador autorizado.
- Nunca expor `SUPABASE_SERVICE_ROLE_KEY`, tokens internos ou credenciais ao cliente MCP/ChatGPT.
- Não alterar nem substituir o exportador atual do navegador sem auditoria e validação.
- Não exigir persistência permanente do MP4 final.
- Manter o trabalho isolado numa branch própria e integrar apenas por PR revisto; não fazer merge sem autorização do utilizador.
- Antes de cada sessão de desenvolvimento, ler este documento e verificar o estado real do repositório, branch, commits, PRs e ficheiros. Este documento é um registo de continuidade, não substitui a validação do código atual.

## 2. Arquitetura-alvo

```text
ChatGPT
   |
   | MCP (conexão autenticada)
   v
Servidor MCP independente
   |
   | credencial de integração com escopo read-only
   v
APIs administrativas internas da Ohona
   |
   +--> Supabase Database: projetos, cenas, palavras, configurações, jobs
   |
   +--> Supabase Storage: imagens e narrações originais
   |
   +--> (fase posterior) Serviço independente de renderização
                         |
                         v
                 Supabase Storage privado
                 bucket temporário de MP4
                         |
                         v
                 ChatGPT analisa o vídeo
```

Responsabilidades previstas:
- **Next.js/Vercel:** aplicação, interface, autenticação normal e APIs existentes; não deve transportar nem renderizar MP4s grandes.
- **Servidor MCP:** autenticação da integração, ferramentas e recursos MCP; não é motor de renderização.
- **APIs administrativas internas:** camada controlada para ler dados da Ohona.
- **Supabase Database:** metadados e dados editáveis do projeto.
- **Supabase Storage:** binários originais e, numa fase posterior, MP4 temporário.
- **Serviço de renderização independente:** apenas se for necessário inspecionar o MP4 final.
- **ChatGPT:** avaliação externa dos materiais e apresentação de recomendações.

## 3. Decisões já estabelecidas

- O MCP será uma ponte de consulta entre ChatGPT e Ohona.
- A primeira versão será somente de leitura.
- O acesso será restrito a administrador/superadministrador.
- O MCP não terá permissões para editar projetos, imagens, áudios, cenas ou exportações.
- A primeira avaliação será feita a partir dos componentes persistidos: roteiro/transcrição, cenas, imagens, narração e configurações.
- O MP4 final não precisa ser guardado permanentemente.
- Se a análise do vídeo exportado for necessária, a proposta é gerar o MP4 fora da Vercel, enviá-lo para um bucket privado separado no Supabase Storage e eliminá-lo automaticamente após 60 minutos.
- A limpeza temporária deverá ser feita pela API de Storage, nunca apagando apenas linhas de metadados.
- A expiração lógica será de 60 minutos. A execução periódica do Cron pode introduzir atraso entre a hora de expiração e a eliminação efetiva; deve existir também limpeza de ficheiros órfãos.
- O Supabase Storage resolve o armazenamento, não a renderização.
- O exportador atual usa APIs do navegador; uma renderização no servidor pode diferir do MP4 que o cliente recebe. É obrigatório estudar e preservar a fidelidade antes de implementar renderização server-side.

## 4. Fases e lista de tarefas

Estados: [x] concluído; [ ] por fazer; [~] em andamento; [!] bloqueado/decisão necessária.

### Fase 1 — Auditoria e fundação MCP

**Estado da fase: [~] EM ANDAMENTO**

Objetivo: compreender a arquitetura real, documentar contratos e preparar a fundação sem alterar o funcionamento atual.

- [x] Confirmar repositório e branch principal.
- [x] Confirmar stack principal: Next.js, TypeScript, Supabase.
- [x] Confirmar estrutura das tabelas principais de projetos, imagens e planeamento.
- [x] Confirmar que projetos guardam `words`, `scenes`, `export_settings`, notas e caminho do áudio.
- [x] Confirmar que as imagens têm registos por projeto/cena e caminho de Storage.
- [x] Identificar APIs existentes de listagem, detalhe, imagens e jobs.
- [x] Identificar o mecanismo atual `requireSupremeAdmin()` e verificar que depende de cookies da sessão Next.js.
- [x] Criar branch isolada `feat/ohona-mcp-foundation`.
- [x] Criar este documento de continuidade.
- [ ] Terminar auditoria das migrations e políticas RLS/Storage relevantes.
- [ ] Auditar integralmente a função de exportação no componente `components/HybridVideoWorkspace.tsx` (captura, áudio, codecs, transições, legendas, efeitos, resolução e download).
- [ ] Confirmar exatamente como são guardados/recuperados todos os recursos multimédia e se os URLs atuais são públicos ou assinados.
- [ ] Verificar a estrutura completa das tabelas de planeamento, chunks e campos adicionais usados pelo editor.
- [ ] Definir contrato das APIs administrativas internas e política de paginação/limites.
- [ ] Definir autenticação MCP: OAuth ou credencial de integração de curta duração, revogável, ligada ao administrador e com escopo read-only.
- [ ] Definir forma de disponibilizar imagens, áudio e metadados ao cliente MCP sem assumir que um URL simples é suficiente.
- [ ] Fechar documento de arquitetura técnica e critérios de aceitação da Fase 1.

**Resultado esperado:** arquitetura validada e contratos documentados; nenhuma alteração no comportamento da produção ou exportação.

### Fase 2 — Servidor MCP e consulta de produções

**Estado da fase: [ ] NÃO INICIADA**

- [ ] Escolher SDK/transporte MCP compatível com a integração pretendida no ChatGPT.
- [ ] Criar servidor MCP independente e configuração de execução/deploy.
- [ ] Implementar autenticação segura e autorização exclusiva de superadministrador.
- [ ] Implementar revogação/rotação de credenciais e validação de escopos.
- [ ] Implementar ferramenta `list_productions` com paginação e filtros.
- [ ] Implementar ferramenta `get_production` para metadados do projeto.
- [ ] Implementar ferramenta `get_script` para roteiro/transcrição, identificando corretamente a fonte de verdade.
- [ ] Implementar ferramenta `get_production_timeline` para cenas, tempos e palavras.
- [ ] Implementar ferramenta `get_export_recipe` para configurações de exportação.
- [ ] Adicionar limites de tamanho, paginação, validação de IDs e tratamento de erros.
- [ ] Garantir que todas as operações são read-only.
- [ ] Criar testes unitários e de integração para autenticação, autorização e isolamento de dados.

**Resultado esperado:** ChatGPT consegue localizar e consultar uma produção sem aceder diretamente ao banco de dados ou às credenciais do Supabase.

### Fase 3 — Acesso seguro aos materiais multimédia

**Estado da fase: [ ] NÃO INICIADA**

- [ ] Implementar ferramenta/recurso `get_scene_assets` ou equivalente para recuperar imagens de cada cena.
- [ ] Disponibilizar imagens em formato que o cliente MCP/ChatGPT consiga efetivamente interpretar visualmente.
- [ ] Implementar acesso controlado à narração original.
- [ ] Determinar se o áudio será entregue como recurso MCP, conteúdo binário suportado ou URL assinado de curta duração.
- [ ] Não expor URLs públicos permanentes de recursos privados.
- [ ] Implementar seleção por cena/faixa temporal para evitar respostas multimédia excessivamente grandes.
- [ ] Confirmar limites reais do cliente MCP para quantidade, tamanho e formatos de imagem/áudio.
- [ ] Testar avaliação cruzada entre roteiro, cenas, imagens e narração.

**Resultado esperado:** ChatGPT consegue avaliar os componentes reais da produção, sem MP4 final.

### Fase 4 — Armazenamento temporário de MP4 no Supabase

**Estado da fase: [ ] NÃO INICIADA**

- [ ] Criar bucket privado exclusivo, proposto: `temporary-video-analysis`.
- [ ] Definir limite de tamanho e MIME permitido de acordo com o plano de renderização.
- [ ] Criar registo de controlo/expiração dos ficheiros temporários, se necessário.
- [ ] Gerar caminhos imprevisíveis e não reutilizáveis por análise.
- [ ] Criar URLs assinados com validade curta.
- [ ] Configurar limpeza automática com Supabase Cron e função segura.
- [ ] Eliminar objetos pela API de Storage após 60 minutos de validade.
- [ ] Implementar limpeza de ficheiros órfãos e tratamento de falhas do Cron.
- [ ] Garantir que o processo de limpeza nunca toca nos buckets originais `hybrid-video-assets` ou `article-images`.
- [ ] Testar expiração, eliminação, concorrência e falhas.
- [ ] Confirmar quotas, custos e limites do Supabase Storage no plano efetivamente utilizado.

**Resultado esperado:** armazenamento privado e efémero do MP4, com expiração lógica de 60 minutos e limpeza automática verificável.

### Fase 5 — Serviço independente de renderização

**Estado da fase: [ ] NÃO INICIADA**

- [ ] Terminar auditoria do exportador atual antes de escolher tecnologia.
- [ ] Definir se será possível partilhar lógica de composição entre navegador e servidor.
- [ ] Avaliar capacidade do servidor Ubuntu existente versus serviço dedicado.
- [ ] Definir fila, concorrência, timeouts, memória, CPU e limites de duração/tamanho.
- [ ] Implementar renderização reproduzível da receita original.
- [ ] Comparar visual e sonoramente a renderização de servidor com a exportação real do navegador.
- [ ] Não substituir o exportador atual.
- [ ] Enviar MP4 finalizado para o bucket temporário.
- [ ] Eliminar ficheiros locais de trabalho após upload ou falha.
- [ ] Implementar proteção contra pedidos duplicados e limpeza de trabalhos abandonados.

**Resultado esperado:** gerar, sob pedido, um MP4 temporário que corresponda fielmente à exportação da Ohona.

### Fase 6 — Integração ChatGPT e validação de ponta a ponta

**Estado da fase: [ ] NÃO INICIADA**

- [ ] Configurar a ligação MCP no ambiente ChatGPT suportado.
- [ ] Validar autenticação do administrador.
- [ ] Testar listagem e seleção da produção mais recente.
- [ ] Testar consulta de roteiro, cenas, imagens e narração.
- [ ] Testar avaliações de coerência narrativa e visual.
- [ ] Testar, se a Fase 5 estiver concluída, acesso ao MP4 e avaliação da montagem final.
- [ ] Confirmar que utilizadores não autorizados não conseguem consultar qualquer produção.
- [ ] Confirmar que nenhuma chave privilegiada é enviada ao ChatGPT.
- [ ] Confirmar expiração e eliminação dos vídeos temporários.
- [ ] Documentar operação, observabilidade, falhas e recuperação.
- [ ] Rever segurança e custos antes de qualquer utilização real.

**Resultado esperado:** integração funcional e segura, sem dependência do MCP para o funcionamento comercial da Ohona.

## 5. Descobertas técnicas confirmadas na auditoria inicial

### Stack e repositório
- Repositório: `SaideLeon/artigoai`.
- Branch principal: `main`.
- Commit-base observado em 2026-12-17: `f0a74911a4adf00f8f1c9b04bfeab26ec0185647`.
- Stack: Next.js 16, React 19, TypeScript e Supabase.
- Dependências atuais não incluem ainda um SDK MCP explícito.

### Persistência
A migration `supabase/26_hybrid_video_projects.sql` define `hybrid_video_projects` com:
- `user_id`, `title`, `format`;
- `audio_storage_path`, nome e MIME do áudio;
- `audio_duration_seconds`;
- `words` (JSONB);
- `scenes` (JSONB);
- `export_settings` (JSONB);
- `notes`;
- datas de criação e atualização.

A migration `supabase/24_hybrid_video_images.sql` define `hybrid_video_images` com:
- `user_id`, `video_id`, `scene_id`;
- `storage_path`, `prompt`;
- `start_time`, `end_time`;
- provider/model e `created_at`.

### Buckets identificados
- `hybrid-video-assets`: bucket privado, definido na migration 26; contém áudio de projeto.
- `article-images`: migration 06 define bucket público. A rota atual de detalhe usa `getPublicUrl` para imagens. **Não assumir que as imagens estão privadas**; decidir se a arquitetura MCP pode reutilizar o URL público atual ou se será necessária migração/novo mecanismo privado, considerando também outros usos desse bucket.

### APIs identificadas
- `GET/POST /api/hybrid/projects`: lista projetos do utilizador autenticado e cria projeto; a criação prepara upload assinado para áudio.
- `GET/PUT/DELETE /api/hybrid/projects/[projectId]`: recupera/atualiza/elimina projeto. O GET cria URL assinado do áudio com validade de 3600 segundos e devolve imagens via URL público de `article-images`.
- `GET/POST/DELETE /api/hybrid/images`: consulta/guarda/remove imagens, com autenticação por cookie Supabase.
- `GET /api/hybrid/plan-jobs/[jobId]`: consulta estado do job e chunks.
- `POST /api/hybrid/plan-jobs/[jobId]/finalize`: consolida cenas do planeamento no projeto.

As rotas existentes dependem de cookies da sessão Supabase. O servidor MCP remoto não deve presumir que pode reutilizar esses cookies.

### Administração
`lib/partners-server.ts` contém:
- `getAuthenticatedServerContext()`;
- `getAuthenticatedServerUser()`;
- `isUserSuperAdmin()`;
- `requireSupremeAdmin()`;
- alias `requirePartnerAdmin`.

`requireSupremeAdmin()` usa sessão/cookies Next.js e o cliente Supabase admin para verificar o perfil/role e e-mail de superadministrador. É referência para a regra de autorização, mas não é diretamente o mecanismo de autenticação MCP.

### Exportação
A pesquisa inicial em `components/HybridVideoWorkspace.tsx` confirmou presença de:
- `MediaRecorder`;
- `captureStream`;
- `AudioContext`;
- `canvas.captureStream`;
- lógica `exportVideo` e download.

A análise da função completa ainda está pendente. Não concluir que o servidor consegue reproduzir o MP4 sem uma auditoria detalhada.

## 6. Ferramentas MCP candidatas

Os nomes abaixo são propostas e podem mudar após a definição dos contratos:
- `list_productions`
- `get_production`
- `get_script`
- `get_scene_assets`
- `get_audio_asset`
- `get_production_timeline`
- `get_export_recipe`
- `get_final_video` (apenas depois das fases temporárias/renderização)

Não criar ferramentas de escrita nesta integração inicial.

## 7. Resumo para a próxima sessão — instruções obrigatórias

Quando retomar o projeto:

1. Ler este ficheiro integralmente antes de propor ou alterar código.
2. Consultar o estado atual do GitHub: `main`, branch de trabalho, commit HEAD, PRs abertos e alterações recentes. Não confiar cegamente nos SHAs ou estados deste documento.
3. Confirmar se a branch `feat/ohona-mcp-foundation` ainda existe e se está atualizada em relação a `main`. Não fazer reset nem sobrescrever alterações.
4. Verificar os checkboxes e atualizar este documento na mesma branch/PR à medida que cada tarefa for realmente concluída.
5. Ler os ficheiros reais antes de os modificar. Este documento resume descobertas, mas o código atual é a fonte de verdade.
6. Antes de iniciar uma fase nova, confirmar dependências e critérios de aceitação da fase anterior.
7. Não marcar uma fase como concluída enquanto todos os seus critérios e testes não estiverem verificados.
8. Não fazer merge de PR nem deploy de produção sem autorização explícita do utilizador.
9. No fim de cada sessão, atualizar: tarefas concluídas, pendentes, ficheiros alterados, testes executados, resultados, commit/PR e próximo passo exato.
10. Se a implementação divergir desta arquitetura, explicar a razão e atualizar este documento antes de prosseguir.

### Próximo passo exato

Continuar a Fase 1: terminar a auditoria de RLS/Storage e das migrations, analisar integralmente o fluxo de exportação de `components/HybridVideoWorkspace.tsx`, confirmar a origem do roteiro e a forma de recuperar todos os ativos. Depois fechar o contrato da autenticação de integração e das APIs administrativas. Só então iniciar a implementação do servidor MCP.

## 8. Registo de sessões

### 2026-12-17 — Sessão inicial
- Confirmado o repositório e a branch principal.
- Criada a branch `feat/ohona-mcp-foundation` a partir do commit `f0a7491`.
- Realizada auditoria inicial de tabelas, APIs, buckets e mecanismo de superadmin.
- Criado este documento.
- Nenhum código funcional da aplicação foi alterado.
- Nenhuma migration foi aplicada.
- Nenhum deploy foi realizado.
- Fase 1 permanece em andamento.
