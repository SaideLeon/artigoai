# Ohóna Vídeo — processamento incremental do plano visual

## Objetivo

Eliminar a dependência de uma única chamada síncrona de até 45 segundos para planear vídeos longos. O plano passa a ser um trabalho durável (job) composto por blocos temporais independentes, persistidos no Supabase.

## Fluxo alvo

1. **Criar job** — a API autenticada valida o projeto, a transcrição, a duração e as preferências. Divide a transcrição em blocos contíguos por tempo e fronteiras de frase, mantendo cada palavra com os timestamps originais. A divisão deve limitar a carga de cada pedido (por exemplo, 30–45 segundos de narração por bloco), sem cortar palavras.
2. **Persistir** — grava um registo em `hybrid_video_plan_jobs` e todos os blocos em `hybrid_video_plan_chunks`. O job guarda estado agregado; cada chunk guarda entrada, tentativas, estado, erro e cenas produzidas.
3. **Processar um bloco por invocação** — uma rota autenticada reclama atomicamente o próximo bloco através de `claim_hybrid_video_plan_chunk(job_id)`, resolve as credenciais do utilizador no servidor e chama o fornecedor com um timeout curto, inferior ao limite da função Vercel. Não enviar chaves ao browser.
4. **Guardar resultado idempotentemente** — ao concluir, valida o JSON, limita as cenas ao intervalo do bloco e grava o resultado no chunk. Repetir uma chamada não deve duplicar cenas: a chave lógica é `(job_id, chunk_index)`.
5. **Progresso e retoma** — o cliente consulta o estado do job e solicita o processamento seguinte. Se a página for recarregada, pode recuperar o job ativo do projeto e continuar a partir do primeiro bloco não concluído. A interface mostra progresso real (blocos concluídos/total), não uma percentagem simulada.
6. **Finalizar** — quando todos os blocos estiverem concluídos, combina as cenas pela ordem temporal, corrige IDs para serem únicos, normaliza fronteiras e valida cobertura, lacunas, sobreposições e timestamps. Guarda o plano final no projeto e marca o job como `completed`.
7. **Falhas e recuperação** — erros por bloco ficam registados sem apagar os resultados anteriores. Cada bloco pode ser tentado até três vezes. Falhas permanentes deixam o job em `failed`, com opção de retomar apenas blocos falhados. Um processo de recuperação deve devolver a `pending` blocos presos em `processing` há demasiado tempo, com limite de tentativas.

## Modelo de dados (migration 27)

### `hybrid_video_plan_jobs`

Um job por tentativa de planeamento do projeto. Guarda utilizador, projeto, formato, idioma, notas, duração, contagem de palavras, estado global, progresso, cenas finais, erro e timestamps.

### `hybrid_video_plan_chunks`

Um registo por segmento temporal. Guarda índice, intervalo, palavras com timestamps, estado, tentativas, cenas produzidas, erro e timestamps. A restrição única `(job_id, chunk_index)` evita duplicação.

### Segurança e concorrência

- RLS restringe leitura/escrita ao proprietário.
- A criação de jobs verifica que o projeto pertence ao utilizador.
- A função SQL `claim_hybrid_video_plan_chunk` reclama o próximo bloco com `FOR UPDATE SKIP LOCKED`, impedindo que duas abas processem simultaneamente o mesmo bloco.
- Credenciais de fornecedores permanecem exclusivamente no servidor.
- Erros e logs não devem conter chaves API, tokens ou conteúdo sensível integral da transcrição.

## Importante: ativação em fases

A migration cria a camada persistente e a função atómica de claim. As rotas de criação/processamento/consulta, a recuperação automática de jobs presos e a integração da interface devem ser ligadas numa fase seguinte antes de ativar este fluxo em produção. A rota síncrona atual continua a ser o caminho ativo até essa integração estar concluída e validada.

## Validação necessária antes de produção

- Aplicar migration 27 no Supabase.
- Testar RLS com dois utilizadores.
- Testar concorrência de duas reclamações simultâneas.
- Testar retoma após recarregar a página.
- Testar bloco falhado e repetição sem duplicação.
- Testar narrações de 2, 11 e 30 minutos.
- Confirmar build Vercel e verificar logs sem segredos.


## Runtime implementado — ativação do processamento por blocos

A implementação runtime está na branch de ativação:
- `POST /api/hybrid/plan-jobs`: valida o projeto do utilizador, divide palavras com timestamps em blocos temporais (alvo de 40 segundos), cria job/chunks e associa o job ao projeto.
- `POST /api/hybrid/plan-jobs/[jobId]/process`: reclama e processa exatamente um bloco por chamada, com timeout do fornecedor limitado, credenciais resolvidas no servidor, contexto visual resumido do bloco anterior e persistência imediata.
- `GET /api/hybrid/plan-jobs/[jobId]`: fornece progresso e estado de cada bloco sem devolver a transcrição completa.
- `POST /api/hybrid/plan-jobs/[jobId]/finalize`: só combina o plano quando todos os blocos estiverem concluídos; grava cenas no projeto.
- O editor executa os pedidos sequencialmente e mostra contagem real de blocos concluídos/total na etapa Direção visual.
- Uma nova tentativa reutiliza o job ativo. Se o job terminou em falha, os blocos falhados são reabertos, preservando os blocos concluídos.
- Blocos que permanecem em processamento por mais de três minutos são libertados para nova tentativa.
- Cada chamada de geração processa um único bloco; a execução total não depende de um timeout monolítico de 45 segundos.

### Migration adicional

Aplicar também `supabase/28_hybrid_video_active_plan_job.sql` no Supabase. Ela adiciona `active_plan_job_id` à tabela de projetos, permitindo associar o job ao projeto e localizá-lo para retoma.

### Limitações operacionais a validar

- A aplicação da migration 28 é obrigatória antes de usar as novas rotas.
- Build, preview e testes com credenciais reais ainda devem ser executados.
- A recuperação de um job após recarregar a página ocorre quando o utilizador retoma a geração a partir do projeto; a interface ainda não inicia automaticamente o worker em segundo plano sem interação.
- A chamada de modelo é limitada a 27 segundos por bloco e uma tentativa de modelo por invocação. Blocos que falhem podem ser repetidos sem perder os blocos concluídos.
