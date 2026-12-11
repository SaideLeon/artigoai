export type WhiteboardColor = "K" | "BL" | "RD" | "G" | "OR" | "PR" | "TL";

export const WHITEBOARD_ACCENT_COLORS: WhiteboardColor[] = [
  "BL",
  "RD",
  "G",
  "OR",
  "PR",
  "TL",
];

export type WhiteboardTransition = "w" | "z" | "p";

export type WhiteboardCharacterMood = "fw" | "ft" | "fi" | "fm" | "fs";

export type WhiteboardIconDef = {
  id: string;
  label: string;
  category: "conceito" | "objeto" | "saude" | "emocao" | "interface";
};

export const WHITEBOARD_ICON_CATALOG: WhiteboardIconDef[] = [
  { id: "page", label: "Documento / Página", category: "objeto" },
  { id: "mag", label: "Pesquisa / Lupa", category: "objeto" },
  { id: "bulb", label: "Ideia / Lâmpada", category: "conceito" },
  { id: "book", label: "Estudo / Livro", category: "objeto" },
  { id: "chart", label: "Gráfico / Resultado", category: "objeto" },
  { id: "globe", label: "Mundo / Web", category: "conceito" },
  { id: "robot", label: "Robô / IA", category: "objeto" },
  { id: "coin", label: "Moeda / Dinheiro", category: "objeto" },
  { id: "lap", label: "Computador / Notebook", category: "objeto" },
  { id: "tool", label: "Ferramentas", category: "objeto" },
  { id: "clock", label: "Relógio / Tempo", category: "conceito" },
  { id: "house", label: "Casa / Lar", category: "objeto" },
  { id: "heart", label: "Coração / Amor / Vida", category: "emocao" },
  { id: "star", label: "Estrela / Destaque / Sagrado", category: "conceito" },
  { id: "brow", label: "Navegador / Site / Blog", category: "interface" },
  { id: "route", label: "Caminho / Escolha / Decisão", category: "conceito" },
  { id: "bussola", label: "Direção / Rumo / Ética", category: "conceito" },
  { id: "braco", label: "Força / Esforço / Superação", category: "conceito" },
  { id: "balanca", label: "Justiça / Equilíbrio / Lei", category: "conceito" },
  { id: "cerebro", label: "Mente / Psicologia / Razão", category: "conceito" },
  { id: "duvida", label: "Dúvida / Pergunta", category: "conceito" },
  { id: "alerta", label: "Alerta / Risco / Problema", category: "conceito" },
  { id: "raio", label: "Rapidez / Choque / Energia", category: "conceito" },
  { id: "nuvem", label: "Nuvem / Clima", category: "conceito" },
  { id: "chuva", label: "Chuva / Tempestade", category: "conceito" },
  { id: "sol", label: "Sol / Esperança / Dia", category: "conceito" },
  { id: "lua", label: "Lua / Noite / Descanso", category: "conceito" },
  { id: "arvore", label: "Árvore / Natureza / Crescimento", category: "conceito" },
  { id: "montanha", label: "Montanha / Desafio / Meta", category: "conceito" },
  { id: "terremoto", label: "Crise / Ruptura", category: "conceito" },
  { id: "gota", label: "Água / Pureza", category: "conceito" },
  { id: "fogo", label: "Fogo / Urgência / Paixão", category: "conceito" },
  { id: "folha", label: "Folha / Ecologia / Orgânico", category: "conceito" },
  { id: "virus", label: "Vírus / Doença", category: "saude" },
  { id: "remedio", label: "Remédio / Tratamento", category: "saude" },
  { id: "cruz", label: "Saúde / Primeiros Socorros", category: "saude" },
  { id: "hospital", label: "Hospital / Clínica", category: "saude" },
  { id: "partido", label: "Coração Partido / Perda", category: "emocao" },
  { id: "coroa", label: "Coroa / Liderança / Vitória", category: "conceito" },
  { id: "escudo", label: "Escudo / Proteção / Segurança", category: "conceito" },
  { id: "chave", label: "Chave / Solução / Acesso", category: "objeto" },
  { id: "cadeado", label: "Cadeado / Privacidade / Bloqueio", category: "objeto" },
  { id: "olho", label: "Olho / Visão / Observação", category: "conceito" },
  { id: "mic", label: "Microfone / Voz / Podcast", category: "objeto" },
  { id: "celular", label: "Celular / App / Mensagem", category: "objeto" },
  { id: "camera", label: "Câmera / Vídeo / Foto", category: "objeto" },
  { id: "foguete", label: "Foguete / Lançamento / Escala", category: "conceito" },
  { id: "bandeira", label: "Bandeira / Campanha / Marco", category: "conceito" },
  { id: "trofeu", label: "Troféu / Prêmio / Conquista", category: "conceito" },
  { id: "pomba", label: "Pomba / Paz / Liberdade", category: "conceito" },
  { id: "pergaminho", label: "Pergaminho / História / Escritura", category: "objeto" },
  { id: "templo", label: "Templo / Instituição / Governo", category: "objeto" },
  { id: "igreja", label: "Igreja / Fé", category: "objeto" },
  { id: "vela", label: "Vela / Memória / Esperança", category: "objeto" },
  { id: "ampulheta", label: "Ampulheta / Prazo / Espera", category: "conceito" },
  { id: "balao", label: "Balão de Fala / Comentário", category: "interface" },
  { id: "like", label: "Curtida / Aprovação", category: "interface" },
  { id: "nota", label: "Dinheiro / Cédula / Preço", category: "objeto" },
  { id: "engrenagem", label: "Engrenagem / Sistema / Processo", category: "conceito" },
  { id: "feliz", label: "Rosto Feliz / Alegria", category: "emocao" },
  { id: "triste", label: "Rosto Triste / Dor", category: "emocao" },
  { id: "dado", label: "Dado / Acaso / Sorte", category: "conceito" },
  { id: "mapa", label: "Mapa / Local / Viagem", category: "objeto" },
  { id: "poder", label: "Poder / Energia / Autoridade", category: "conceito" },
  { id: "certo", label: "Certo / Aprovado / Sim", category: "interface" },
  { id: "errado", label: "Errado / Proibido / Não", category: "interface" },
  { id: "alvo", label: "Alvo / Objetivo / Foco", category: "conceito" },
  { id: "infinito", label: "Infinito / Eternidade / Contínuo", category: "conceito" },
];

export const WHITEBOARD_ICON_SET = new Set(
  WHITEBOARD_ICON_CATALOG.map((item) => item.id)
);

export const WHITEBOARD_ICON_ALIASES: Record<string, string> = {
  dinheiro: "nota",
  money: "nota",
  dollar: "coin",
  ideia: "bulb",
  lupa: "mag",
  search: "mag",
  livro: "book",
  study: "book",
  grafico: "chart",
  mundo: "globe",
  world: "globe",
  ia: "robot",
  ai: "robot",
  notebook: "lap",
  laptop: "lap",
  computador: "lap",
  relogio: "clock",
  tempo: "clock",
  casa: "house",
  coracao: "heart",
  estrela: "star",
  site: "brow",
  blog: "brow",
  browser: "brow",
  caminho: "route",
  decisao: "route",
  forca: "braco",
  justica: "balanca",
  mente: "cerebro",
  pergunta: "duvida",
  perigo: "alerta",
  energia: "raio",
  agua: "gota",
  saude: "cruz",
  vitoria: "trofeu",
  premio: "trofeu",
  sucesso: "foguete",
  seguranca: "escudo",
  privacidade: "cadeado",
  voz: "mic",
  microfone: "mic",
  audio: "mic",
  video: "camera",
  check: "certo",
  ok: "certo",
  x: "errado",
  erro: "errado",
  meta: "alvo",
  processo: "engrenagem",
  sistema: "engrenagem",
  comentario: "balao",
  comentarios: "balao",
  documento: "page",
  artigo: "page",
  texto: "page",
};

export function resolveWhiteboardIconName(rawName: unknown): string {
  if (typeof rawName !== "string") return "bulb";
  const cleaned = rawName
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (WHITEBOARD_ICON_SET.has(cleaned)) return cleaned;
  if (WHITEBOARD_ICON_ALIASES[cleaned]) return WHITEBOARD_ICON_ALIASES[cleaned];
  return "bulb";
}

export const WHITEBOARD_CHARACTER_WHO_TOKENS = new Set([
  "bebe",
  "crianca",
  "menino",
  "menina",
  "jovem",
  "adulto",
  "adulta",
  "homem",
  "mulher",
  "idoso",
  "idosa",
  "velho",
  "velha",
  "m",
  "f",
  "clara",
  "media",
  "escura",
  "barba",
  "oculos",
  "medico",
  "medica",
  "enfermeiro",
  "enfermeira",
  "professor",
  "professora",
  "juiz",
  "juiza",
  "filosofo",
  "filosofa",
  "engenheiro",
  "engenheira",
  "cientista",
  "cozinheiro",
  "cozinheira",
  "policial",
  "policia",
  "bombeiro",
  "bombeira",
  "piloto",
  "agricultor",
  "agricultora",
  "atleta",
  "artista",
  "empresario",
  "empresaria",
  "estudante",
  "aluno",
  "aluna",
  "formando",
  "padre",
  "freira",
  "pastor",
  "teologo",
  "teologa",
  "monja",
  "rei",
  "rainha",
  "doutor",
  "doutora",
]);

export function sanitizeCharacterWho(rawWho: unknown): string | undefined {
  if (typeof rawWho !== "string" || !rawWho.trim()) return undefined;
  const tokens = rawWho
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[.\s,_/+]+/)
    .map((t) => t.trim())
    .filter((t) => WHITEBOARD_CHARACTER_WHO_TOKENS.has(t));
  if (tokens.length === 0) return undefined;
  return Array.from(new Set(tokens)).slice(0, 4).join(".");
}

export type WhiteboardTrackInfo = {
  id: number;
  nome: string;
  mood: string;
  desc: string;
  bpm: number;
};

export const DEFAULT_WHITEBOARD_TRACK = 3;

export const TRILHAS_CATALOG: WhiteboardTrackInfo[] = [
  {
    id: 0,
    nome: "Sem música de fundo",
    mood: "Apenas voz + traços",
    desc: "Somente a locução e os efeitos sutis de caneta e pop",
    bpm: 0,
  },
  {
    id: 1,
    nome: "Sol da Manhã",
    mood: "Euforia",
    desc: "118 BPM · Dó maior · ukulele, marimba, palmas e chocalho",
    bpm: 118,
  },
  {
    id: 2,
    nome: "Passos Leves",
    mood: "Alegre e leve",
    desc: "108 BPM · Sol maior · violão dedilhado, glockenspiel e bumbo suave",
    bpm: 108,
  },
  {
    id: 3,
    nome: "Violão Alegre",
    mood: "Alegre e acolhedora",
    desc: "95 BPM · Dó maior · violão dedilhado e chocalho (trilha clássica)",
    bpm: 95,
  },
  {
    id: 4,
    nome: "Marimba Tropical",
    mood: "Festiva",
    desc: "100 BPM · Fá maior · marimba, baixo e palmas",
    bpm: 100,
  },
  {
    id: 5,
    nome: "Piano Otimista",
    mood: "Otimista e calma",
    desc: "90 BPM · Ré maior · piano, pad suave e eco",
    bpm: 90,
  },
  {
    id: 6,
    nome: "Lo-fi Café",
    mood: "Descontraída",
    desc: "80 BPM · Dó maior com sétimas · piano elétrico, bateria suave e vinil",
    bpm: 80,
  },
  {
    id: 7,
    nome: "Horizonte",
    mood: "Serena e esperançosa",
    desc: "72 BPM · Lá maior · pad aberto e sinos com eco",
    bpm: 72,
  },
  {
    id: 8,
    nome: "Entardecer",
    mood: "Pensativa",
    desc: "66 BPM · Lá menor · violão lento e pad grave",
    bpm: 66,
  },
  {
    id: 9,
    nome: "Saudade",
    mood: "Nostálgica",
    desc: "60 BPM · Ré menor · piano lento com eco longo e pad grave",
    bpm: 60,
  },
  {
    id: 10,
    nome: "Chuva na Janela",
    mood: "Melancólica e introspectiva",
    desc: "54 BPM · Mi menor · piano esparso, drone grave e chuva",
    bpm: 54,
  },
];

export const TRANSITION_LABELS: Record<
  WhiteboardTransition,
  { label: string; desc: string }
> = {
  w: { label: "Pano do apagador", desc: "Apagador limpa e revela a próxima cena" },
  z: { label: "Zoom dinâmico", desc: "Transição com zoom suave para dentro" },
  p: { label: "Virada de página", desc: "Deslize lateral estilo folha de caderno" },
};
