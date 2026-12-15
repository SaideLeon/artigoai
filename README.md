# Ohona — Estúdio de Criação de Vídeos com IA

Ohona é uma aplicação web para transformar ideias, narrações e áudio sincronizado em projetos de vídeo organizados em cenas visuais, imagens, legendas e elementos editáveis.

A aplicação é construída com **Next.js App Router**, **React**, **TypeScript**, **Tailwind CSS** e **Supabase**, com deploy na Vercel.

## Produto principal

O foco do produto é o **Ohona Vídeo**:

- Estúdio de Áudio para preparar narrações e transferi-las para o editor.
- Importação de áudio e transcrição sincronizada.
- Planeamento visual por IA dividido em blocos temporais persistidos.
- Progresso por etapa e por bloco, com possibilidade de retomar trabalho interrompido.
- Geração e organização de imagens para acompanhar a narrativa.
- Legendas sincronizadas e Kinetic Typography.
- Direção visual, movimentos, efeitos e trilha sonora.
- Projetos guardados na nuvem e recuperação com progresso visual.
- Editor para rever e ajustar o projeto.

A criação de artigos permanece como funcionalidade complementar, não como foco principal da marca.

## Arquitetura de planeamento por blocos

O planeamento de narrações longas não depende de uma única chamada monolítica. A transcrição é dividida em blocos temporais, cada bloco é processado numa invocação individual e os resultados são persistidos progressivamente no Supabase. O editor consulta o progresso, orquestra o processamento e permite retomar blocos pendentes ou falhados.

## Executar localmente

```bash
npm install
cp .env.local.example .env.local
npm run dev
```

Abrir http://localhost:3000.

## Serviços

- **Supabase**: autenticação, PostgreSQL, políticas RLS e armazenamento de projetos.
- **Vercel**: hospedagem e execução das rotas.
- **Fornecedores de IA**: dependem das configurações e das chaves de API disponibilizadas na aplicação. Consultar a interface para modelos compatíveis.

Nunca colocar chaves de API em código público, documentação, logs do navegador ou commits.

## Migrations

Os scripts SQL versionados encontram-se em `supabase/`. Aplicar as migrations no projeto Supabase na ordem indicada e confirmar as políticas RLS antes de disponibilizar alterações em produção.

## Documentação de produto para sistemas de IA

Consultar `public/llms.txt`. Esse ficheiro descreve o posicionamento atual do Ohona e o fluxo de criação de vídeo.
