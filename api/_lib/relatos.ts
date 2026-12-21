/**
 * Regras dos preços informados por usuários. Sem dependências de rede, para poder testar.
 */

export const COMBUSTIVEIS = [
  "gasolina_comum",
  "gasolina_aditivada",
  "etanol",
  "diesel_s10",
  "gnv",
] as const;
export type Combustivel = (typeof COMBUSTIVEIS)[number];

/** Um preço informado é mostrado por este tempo. */
export const VALIDADE_DIAS = 7;
/** Depois disso o registro (e o hash do IP) é apagado. */
export const RETENCAO_DIAS = 30;
/** Envios aceitos por pessoa (hash do IP) em 24 horas. */
export const LIMITE_POR_DIA = 5;
/** Teto de registros guardados, para o arquivo não crescer sem limite. */
export const MAXIMO_RELATOS = 5000;
/** Quanto um preço pode se afastar da mediana da ANP para o combustível. */
export const TOLERANCIA = 0.35;

const DIA = 24 * 60 * 60 * 1000;

export interface Relato {
  cnpj: string;
  combustivel: Combustivel;
  valor: number;
  /** ISO 8601 */
  em: string;
  /** sha256(IP + sal); nunca o IP em si. */
  autor: string;
  /** "errado" marca uma contestação ("Preço errado?"), sem valor. Ausente: um preço. */
  tipo?: "errado";
}

export interface Referencia {
  cnpjs: Set<string>;
  /** Faixa aceita de preço por combustível. */
  faixas: Record<Combustivel, { min: number; max: number }>;
}

interface PostoReferencia {
  cnpj: string;
  precos: Partial<Record<string, { valor: number }>>;
}

const FAIXA_PADRAO = { min: 1, max: 20 };

function mediana(valores: number[]): number {
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2;
}

/** Monta a referência (postos válidos e faixas de preço) a partir do postos.json. */
export function montarReferencia(postos: PostoReferencia[]): Referencia {
  const faixas = {} as Referencia["faixas"];
  for (const c of COMBUSTIVEIS) {
    const valores = postos
      .map((p) => p.precos[c]?.valor)
      .filter((v): v is number => typeof v === "number");
    if (valores.length < 3) {
      faixas[c] = FAIXA_PADRAO;
      continue;
    }
    const m = mediana(valores);
    faixas[c] = {
      min: Math.max(FAIXA_PADRAO.min, Math.round(m * (1 - TOLERANCIA) * 100) / 100),
      max: Math.min(FAIXA_PADRAO.max, Math.round(m * (1 + TOLERANCIA) * 100) / 100),
    };
  }
  return { cnpjs: new Set(postos.map((p) => p.cnpj)), faixas };
}

export type Validacao =
  | { ok: true; cnpj: string; combustivel: Combustivel; valor: number; errado?: true }
  | { ok: false; erro: string; silencioso?: boolean };

/** Confere o corpo enviado pelo formulário. `silencioso` marca robôs (honeypot preenchido). */
export function validarEnvio(corpo: unknown, ref: Referencia): Validacao {
  if (!corpo || typeof corpo !== "object") return { ok: false, erro: "Envio inválido." };
  const dados = corpo as Record<string, unknown>;

  if (typeof dados.site === "string" && dados.site.trim() !== "") {
    return { ok: false, erro: "Envio recusado.", silencioso: true };
  }

  const cnpj = typeof dados.cnpj === "string" ? dados.cnpj.replace(/\D/g, "") : "";
  if (!ref.cnpjs.has(cnpj)) return { ok: false, erro: "Posto não encontrado." };

  const combustivel = dados.combustivel;
  if (typeof combustivel !== "string" || !COMBUSTIVEIS.includes(combustivel as Combustivel)) {
    return { ok: false, erro: "Combustível inválido." };
  }

  if (dados.errado === true) {
    return { ok: true, cnpj, combustivel: combustivel as Combustivel, valor: 0, errado: true };
  }

  const bruto =
    typeof dados.valor === "number"
      ? dados.valor
      : typeof dados.valor === "string"
        ? Number(dados.valor.trim().replace(",", "."))
        : Number.NaN;
  if (!Number.isFinite(bruto)) return { ok: false, erro: "Informe o preço, por exemplo 5,89." };
  const valor = Math.round(bruto * 100) / 100;
  const faixa = ref.faixas[combustivel as Combustivel];
  if (valor < faixa.min || valor > faixa.max) {
    return {
      ok: false,
      erro: `Esse preço está fora do esperado (entre ${faixa.min.toFixed(2).replace(".", ",")} e ${faixa.max.toFixed(2).replace(".", ",")}). Confira o valor.`,
    };
  }
  return { ok: true, cnpj, combustivel: combustivel as Combustivel, valor };
}

/** Remove registros mais antigos que a retenção. */
export function podar(relatos: Relato[], agora: Date): Relato[] {
  const limite = agora.getTime() - RETENCAO_DIAS * DIA;
  return relatos.filter((r) => Date.parse(r.em) >= limite);
}

export function enviosNasUltimas24h(relatos: Relato[], autor: string, agora: Date): number {
  const limite = agora.getTime() - DIA;
  return relatos.filter((r) => r.autor === autor && Date.parse(r.em) >= limite).length;
}

/**
 * Acrescenta o relato. Um novo envio da mesma pessoa, do mesmo tipo, para o mesmo posto e
 * combustível nas últimas 24 horas substitui o anterior (corrige um erro de digitação sem
 * contar duas vezes).
 */
export function acrescentar(relatos: Relato[], novo: Relato, agora: Date): Relato[] {
  const limite = agora.getTime() - DIA;
  const resto = podar(relatos, agora).filter(
    (r) =>
      !(
        r.autor === novo.autor &&
        r.cnpj === novo.cnpj &&
        r.combustivel === novo.combustivel &&
        r.tipo === novo.tipo &&
        Date.parse(r.em) >= limite
      ),
  );
  resto.push(novo);
  return resto.slice(-MAXIMO_RELATOS);
}

export interface PrecoInformado {
  valor: number;
  /** Data do envio mais recente (ISO). */
  data: string;
  /** Quantos envios entraram na conta. */
  quantos: number;
}

export type Publico = Record<string, Partial<Record<Combustivel, PrecoInformado>>>;

interface Situacao {
  cnpj: string;
  combustivel: Combustivel;
  /** Mediana dos envios da janela, ou null sem envio de preço vigente. */
  valor: number | null;
  /** Data do envio de preço mais recente (ISO). */
  data: string | null;
  /** Pessoas que enviaram preço na janela. */
  envios: number;
  /** Pessoas que marcaram "Preço errado?" depois do envio mais recente. */
  contestacoes: number;
}

/**
 * Para cada posto e combustível: a mediana dos envios feitos nas 24 horas que antecedem o
 * mais recente (se este tiver menos de 7 dias) e quantas pessoas contestaram depois dele.
 */
function situacoes(relatos: Relato[], agora: Date): Situacao[] {
  const validade = agora.getTime() - VALIDADE_DIAS * DIA;
  const grupos = new Map<string, Relato[]>();
  for (const r of relatos) {
    if (Date.parse(r.em) < validade) continue;
    const chave = `${r.cnpj}|${r.combustivel}`;
    const lista = grupos.get(chave);
    if (lista) lista.push(r);
    else grupos.set(chave, [r]);
  }
  const resultado: Situacao[] = [];
  for (const lista of grupos.values()) {
    const { cnpj, combustivel } = lista[0];
    const precos = lista.filter((r) => r.tipo !== "errado");
    if (!precos.length) {
      resultado.push({ cnpj, combustivel, valor: null, data: null, envios: 0, contestacoes: 0 });
      continue;
    }
    const ultimo = precos.reduce((a, b) => (Date.parse(b.em) > Date.parse(a.em) ? b : a));
    const janela = Date.parse(ultimo.em) - DIA;
    const recentes = precos.filter((r) => Date.parse(r.em) >= janela);
    const contestadores = new Set(
      lista
        .filter((r) => r.tipo === "errado" && Date.parse(r.em) > Date.parse(ultimo.em))
        .map((r) => r.autor),
    );
    resultado.push({
      cnpj,
      combustivel,
      valor: Math.round(mediana(recentes.map((r) => r.valor)) * 100) / 100,
      data: ultimo.em,
      envios: new Set(recentes.map((r) => r.autor)).size,
      contestacoes: contestadores.size,
    });
  }
  return resultado;
}

/** Um preço sai do site quando tem tantas contestações quanto pessoas que o enviaram. */
function contestado(s: Situacao): boolean {
  return s.contestacoes > 0 && s.contestacoes >= s.envios;
}

/**
 * O que o site mostra. A mediana evita que um envio isolado e errado prevaleça sobre os
 * outros, e um preço contestado some até alguém enviar o preço de novo.
 */
export function publicar(relatos: Relato[], agora: Date): Publico {
  const publico: Publico = {};
  for (const s of situacoes(relatos, agora)) {
    if (s.valor === null || s.data === null || contestado(s)) continue;
    publico[s.cnpj] ??= {};
    publico[s.cnpj][s.combustivel] = { valor: s.valor, data: s.data, quantos: s.envios };
  }
  return publico;
}

export interface LinhaModeracao {
  cnpj: string;
  combustivel: Combustivel;
  valor: number | null;
  data: string | null;
  envios: number;
  contestacoes: number;
  /** Se o site está mostrando o preço agora. */
  visivel: boolean;
}

/** Visão para quem modera: tudo o que está vigente, sem identificar ninguém. */
export function resumoModeracao(relatos: Relato[], agora: Date): LinhaModeracao[] {
  return situacoes(relatos, agora)
    .map((s) => ({ ...s, visivel: s.valor !== null && !contestado(s) }))
    .sort((a, b) => (b.data ?? "").localeCompare(a.data ?? ""));
}

/** Tira os registros (preços e contestações) de um posto, de um combustível ou de todos. */
export function remover(
  relatos: Relato[],
  cnpj: string,
  combustivel?: Combustivel,
): { restantes: Relato[]; removidos: Relato[] } {
  const alvo = (r: Relato) =>
    r.cnpj === cnpj && (combustivel === undefined || r.combustivel === combustivel);
  return { restantes: relatos.filter((r) => !alvo(r)), removidos: relatos.filter(alvo) };
}

/** Lê o arquivo guardado, descartando o que não tiver o formato esperado. */
export function lerArquivo(texto: string): Relato[] {
  try {
    const dados = JSON.parse(texto) as unknown;
    if (!Array.isArray(dados)) return [];
    return dados.filter(
      (r): r is Relato =>
        !!r &&
        typeof r.cnpj === "string" &&
        COMBUSTIVEIS.includes(r.combustivel) &&
        typeof r.valor === "number" &&
        typeof r.em === "string" &&
        typeof r.autor === "string" &&
        (r.tipo === undefined || r.tipo === "errado"),
    );
  } catch {
    return [];
  }
}
