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
