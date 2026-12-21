# Ohona — Fidelidade contextual na direção visual

## Objetivo

Quando o utilizador importar um ZIP com áudio e legendas/SRT, a Ohona deve analisar a narração sincronizada e criar cenas cujas imagens representem fielmente o que está a ser dito em cada intervalo. A prioridade não é produzir imagens apenas bonitas ou cinematográficas: é produzir imagens pertinentes para a mensagem.

## Fluxo abrangido

1. O utilizador importa o ZIP com áudio e legenda.
2. O fluxo de importação preserva a transcrição/legenda e os timestamps.
3. As palavras temporizadas alimentam o planeador de cenas.
4. O planeador divide a narração em cenas e define o objetivo visual e o imagePrompt.
5. O gerador de imagens utiliza o imagePrompt de cada cena.

O fluxo de ZIP e o planeamento em blocos devem obedecer às mesmas regras de direção visual. O diretor manual de cenas também deve respeitá-las ao aperfeiçoar prompts.

## Regras obrigatórias

- **Correspondência literal do sujeito:** se o trecho mencionar uma pessoa, mostrar uma pessoa; se mencionar uma criança, mostrar uma criança; se mencionar um idoso, mostrar uma pessoa idosa; se mencionar uma família, mostrar uma família.
- **Correspondência da ação:** alguém a pensar deve ser representado em atitude de reflexão; alguém a ajudar deve aparecer a prestar ajuda; uma situação de sofrimento humano deve mostrar pessoas em contexto coerente com esse sofrimento.
- **Contexto histórico:** se a narração situar um acontecimento antes de Cristo, na Antiguidade, no período bíblico ou noutra época, as pessoas, roupas, arquitetura, objetos e ambiente devem ser historicamente plausíveis. Não introduzir elementos modernos.
- **Sem invenção histórica:** não atribuir uma cultura, local, personagem ou detalhe específico que a narração não sustente. Representar a época de forma plausível quando os dados forem limitados.
- **Simbolismo equilibrado:** plantas, objetos, paisagens e metáforas continuam permitidos para ideias abstratas, fé, esperança, natureza e conceitos sem sujeito concreto. Não podem substituir sistematicamente pessoas quando a narração descreve experiências humanas.
- **Presença humana em cenas de objetos:** quando um objeto ou elemento material for descrito, incluir pelo menos uma pessoa visível a interagir com ele; não produzir objetos isolados. Conceitos puramente abstratos e fenómenos naturais sem objeto humano podem continuar a ser representados simbolicamente sem pessoas.
- **Continuidade:** manter coerência de personagens, idade, aparência, vestuário, época e cenário entre cenas do mesmo acontecimento.
- **Teste de pertinência:** se a imagem for apenas atmosférica, genérica ou esteticamente bonita, mas não ajudar a compreender o trecho, o prompt deve ser refeito.

## Exemplos de comportamento esperado

| Trecho da narração | Direção visual esperada |
| --- | --- |
| “Uma pessoa ficou em silêncio, pensando no que aconteceu.” | Pessoa em atitude de reflexão, expressão e postura compatíveis. |
| “Uma criança procurava a mãe.” | Criança visível como sujeito principal; não substituir por brinquedos ou uma paisagem vazia. |
| “Na época de Abraão, antes de Cristo...” | Pessoas com vestuário, arquitetura e objetos plausíveis para a Antiguidade; sem elementos modernos. |
| “Uma família perdeu a sua casa.” | Família em situação humana coerente com a perda e o contexto narrado. |
| “A esperança começou a nascer.” | Pode usar pessoas, luz, natureza ou metáfora, conforme o restante do trecho. |
| “O rei ergueu o cálice durante o banquete.” | Rei visível a segurar o cálice, com vestuário e salão coerentes com a época. |\n| “A chuva começou a cair sobre a floresta.” | Floresta e chuva; não é necessário inserir pessoas se não houver objeto ou ação humana descrita. |

## Implementação nesta alteração

As regras partilhadas ficam em `lib/hybrid/plan-rules.ts` e são incluídas nos prompts de:
- planeamento completo em `app/api/hybrid/plan/route.ts`;
- planeamento por blocos em `lib/hybrid/chunked-plan.ts`;
- aperfeiçoamento manual em `app/api/hybrid/scene-director/route.ts`.

Os testes em `tests/hybrid-plan-rules.test.ts` verificam a identidade artística padrão e as regras de presença humana e fidelidade histórica.

## Critérios de aceitação

- ZIP com áudio e SRT continua a usar o fluxo atual de importação; não deve exigir novo formato de ZIP.
- As palavras e timestamps continuam a ser preservados.
- O planeador deve criar prompts específicos por trecho, não prompts genéricos reutilizados.
- Referências explícitas a pessoas, idades, ações e épocas históricas devem aparecer refletidas nos prompts.
- Elementos simbólicos continuam possíveis quando adequados, sem desviar a narrativa.
- Planeamento completo, planeamento por blocos e diretor manual devem usar a mesma orientação.
- Não alterar o exportador, o formato de armazenamento ou a integração MCP nesta alteração.

## Estado

Alteração em branch isolada para revisão. Não fazer merge nem deploy de produção sem autorização explícita. O desenvolvimento MCP fica pausado; o roadmap MCP existente é preservado para retoma posterior.
