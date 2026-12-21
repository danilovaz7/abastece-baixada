export type Combustivel =
  | "gasolina_comum"
  | "gasolina_aditivada"
  | "etanol"
  | "diesel_s10"
  | "gnv";

export type Precisao = "posto" | "endereco" | "rua" | "bairro" | "manual";

export interface Preco {
  valor: number;
  unidade: string;
  data: string;
  /** Presente quando o preço veio de usuários, não da pesquisa da ANP. */
  informado?: { quantos: number };
}

export interface Posto {
  cnpj: string;
  nome: string;
  razaoSocial: string;
  bandeira: string;
  endereco: {
    logradouro: string;
    numero: string;
    complemento: string;
    bairro: string;
    cep: string;
    municipio: string;
    uf: string;
  };
  precos: Partial<Record<Combustivel, Preco>>;
  local: { lat: number; lon: number; precisao: Precisao } | null;
}

export interface Dados {
  geradoEm: string;
  semanas: { inicio: string | null; fim: string | null; url: string }[];
  postos: Posto[];
}

export const NOMES_COMBUSTIVEL: Record<Combustivel, string> = {
  gasolina_comum: "Gasolina comum",
  gasolina_aditivada: "Gasolina aditivada",
  etanol: "Etanol",
  diesel_s10: "Diesel S10",
  gnv: "GNV",
};

export type Faixa = "barato" | "medio" | "caro";

const moeda = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
});

export function escapar(texto: string): string {
  return texto.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

export function formatarPreco(valor: number): string {
  return moeda.format(valor);
}

export function formatarData(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
}

export function formatarEndereco(posto: Posto): string {
  const e = posto.endereco;
  const rua = [e.logradouro, e.numero].filter(Boolean).join(", ");
  return [rua, e.bairro, e.municipio].filter(Boolean).map(titulo).join(" · ");
}

/** "AVENIDA ANA COSTA" -> "Avenida Ana Costa", mantendo preposições em minúsculas. */
export function titulo(texto: string): string {
  const minusculas = new Set(["de", "da", "do", "das", "dos", "e"]);
  return texto
    .toLocaleLowerCase("pt-BR")
    .split(/\s+/)
    .map((p, i) =>
      i > 0 && minusculas.has(p) ? p : p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1),
    )
    .join(" ");
}

/**
 * Classifica cada preço pela posição entre os postos que vendem o combustível:
 * o terço mais barato, o do meio e o mais caro. Empates ficam na mesma faixa.
 */
export function faixasDePreco(postos: Posto[], combustivel: Combustivel): Map<string, Faixa> {
  const valores = postos
    .map((p) => p.precos[combustivel]?.valor)
    .filter((v): v is number => v !== undefined)
    .sort((a, b) => a - b);
  const faixas = new Map<string, Faixa>();
  if (valores.length === 0) return faixas;

  const limiteBarato = valores[Math.floor((valores.length - 1) / 3)];
  const limiteCaro = valores[Math.ceil(((valores.length - 1) * 2) / 3)];
  for (const posto of postos) {
    const valor = posto.precos[combustivel]?.valor;
    if (valor === undefined) continue;
    faixas.set(
      posto.cnpj,
      valor <= limiteBarato ? "barato" : valor >= limiteCaro ? "caro" : "medio",
    );
  }
  return faixas;
}

export async function carregarDados(url = "/data/postos.json"): Promise<Dados> {
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`Falha ao carregar os preços (HTTP ${resposta.status})`);
  return (await resposta.json()) as Dados;
}

export const CIDADES = ["Santos", "São Vicente", "Guarujá", "Cubatão"] as const;

export function combustiveisDisponiveis(postos: Posto[]): Combustivel[] {
  return (Object.keys(NOMES_COMBUSTIVEL) as Combustivel[]).filter((c) =>
    postos.some((p) => p.precos[c]),
  );
}

/** Postos que vendem o combustível, na cidade escolhida (ou em todas), do mais barato ao mais caro. */
export function ranking(postos: Posto[], combustivel: Combustivel, cidade: string | null): Posto[] {
  return postos
    .filter((p) => p.precos[combustivel] && (!cidade || p.endereco.municipio === cidade))
    .sort(
      (a, b) =>
        a.precos[combustivel]!.valor - b.precos[combustivel]!.valor ||
        b.precos[combustivel]!.data.localeCompare(a.precos[combustivel]!.data) ||
        a.nome.localeCompare(b.nome, "pt-BR"),
    );
}

export const TANQUE_LITROS = 50;

export interface Resumo {
  menor: number;
  maior: number;
  diferenca: number;
  economiaTanque: number | null;
}

/** Diferença entre o posto mais barato e o mais caro de uma lista já ordenada. */
export function resumir(ordenados: Posto[], combustivel: Combustivel): Resumo | null {
  if (ordenados.length < 2) return null;
  const menor = ordenados[0].precos[combustivel]!.valor;
  const maior = ordenados[ordenados.length - 1].precos[combustivel]!.valor;
  const diferenca = Math.round((maior - menor) * 100) / 100;
  const porLitro = ordenados[0].precos[combustivel]!.unidade.includes("litro");
  return {
    menor,
    maior,
    diferenca,
    economiaTanque: porLitro ? Math.round(diferenca * TANQUE_LITROS * 100) / 100 : null,
  };
}

const MARCAS: Record<string, string> = {
  VIBRA: "Petrobras (Vibra)",
  RAIZEN: "Shell (Raízen)",
  IPIRANGA: "Ipiranga",
  ALE: "ALE",
  BRANCA: "Bandeira branca",
};

/** Nome da bandeira como o público conhece; a ANP usa o nome da distribuidora. */
export function nomeBandeira(bandeira: string): string {
  return MARCAS[bandeira] ?? titulo(bandeira);
}

/** Postos da cidade escolhida (ou de todas) sem preço do combustível, em ordem alfabética. */
export function semPreco(postos: Posto[], combustivel: Combustivel, cidade: string | null): Posto[] {
  return postos
    .filter((p) => !p.precos[combustivel] && (!cidade || p.endereco.municipio === cidade))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Preços informados por usuários, como a API os publica. */
export type Informados = Record<
  string,
  Partial<Record<Combustivel, { valor: number; data: string; quantos: number }>>
>;

export const UNIDADE: Record<Combustivel, string> = {
  gasolina_comum: "R$ / litro",
  gasolina_aditivada: "R$ / litro",
  etanol: "R$ / litro",
  diesel_s10: "R$ / litro",
  gnv: "R$ / m³",
};

/**
 * Junta os preços informados aos da ANP. Vale o mais recente: o informado substitui
 * o da ANP quando foi enviado no mesmo dia da coleta ou depois.
 */
export function mesclarInformados(postos: Posto[], informados: Informados): Posto[] {
  return postos.map((posto) => {
    const doPosto = informados[posto.cnpj];
    if (!doPosto) return posto;
    const precos = { ...posto.precos };
    for (const c of Object.keys(doPosto) as Combustivel[]) {
      const inf = doPosto[c];
      if (!inf || !(c in NOMES_COMBUSTIVEL)) continue;
      const anp = posto.precos[c];
      if (anp && !anp.informado && anp.data.slice(0, 10) > inf.data.slice(0, 10)) continue;
      precos[c] = {
        valor: inf.valor,
        unidade: UNIDADE[c],
        data: inf.data,
        informado: { quantos: inf.quantos },
      };
    }
    return { ...posto, precos };
  });
}

export async function carregarInformados(url = "/api/precos"): Promise<Informados> {
  try {
    const resposta = await fetch(url);
    if (!resposta.ok || !resposta.headers.get("content-type")?.includes("json")) return {};
    return (await resposta.json()) as Informados;
  } catch {
    return {};
  }
}

/** "hoje", "ontem", "há 3 dias". */
export function haQuanto(iso: string, agora = new Date()): string {
  const dia = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  // "2026-12-14" (só a data) é um dia do calendário, não meia-noite UTC.
  const quando = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  const dias = Math.round((dia(agora) - dia(quando)) / 86_400_000);
  if (dias <= 0) return "hoje";
  if (dias === 1) return "ontem";
  return `há ${dias} dias`;
}

/** Texto da origem do preço, para a lista e o mapa. */
export function origemDoPreco(preco: Preco, agora = new Date()): string {
  if (!preco.informado) return `Coleta ANP em ${formatarData(preco.data)}`;
  const q = preco.informado.quantos;
  return `Informado por ${q === 1 ? "usuário" : `${q} usuários`} ${haQuanto(preco.data, agora)}`;
}

/**
 * Postos que caem exatamente no mesmo ponto (centro da mesma rua ou bairro) ficam
 * em círculo ao redor dele, para nenhum marcador esconder outro.
 */
export function espalhar(postos: Posto[], raio = 0.0003): Map<string, [number, number]> {
  const grupos = new Map<string, Posto[]>();
  for (const p of postos) {
    if (!p.local) continue;
    const chave = `${p.local.lat},${p.local.lon}`;
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(p);
    else grupos.set(chave, [p]);
  }
  const pontos = new Map<string, [number, number]>();
  for (const grupo of grupos.values()) {
    grupo.sort((a, b) => a.cnpj.localeCompare(b.cnpj));
    grupo.forEach((p, i) => {
      const { lat, lon } = p.local!;
      if (grupo.length === 1) {
        pontos.set(p.cnpj, [lat, lon]);
        return;
      }
      const angulo = (2 * Math.PI * i) / grupo.length;
      const escala = 1 / Math.cos((lat * Math.PI) / 180);
      pontos.set(p.cnpj, [lat + raio * Math.cos(angulo), lon + raio * Math.sin(angulo) * escala]);
    });
  }
  return pontos;
}

const REPOSITORIO = "https://github.com/danilovaz7/abastece-baixada";

/** Link para avisar de local errado, posto fechado ou posto que falta (formulário no GitHub). */
export function linkCorrecao(posto?: Posto): string {
  const params = new URLSearchParams({ template: "posto.yml" });
  if (posto) {
    params.set("title", `Correção: ${titulo(posto.nome)}`);
    params.set("posto", `${titulo(posto.nome)} (CNPJ ${posto.cnpj}), ${formatarEndereco(posto)}`);
  } else {
    params.set("title", "Posto faltando");
  }
  return `${REPOSITORIO}/issues/new?${params}`;
}

const SUFIXOS = [
  /\s*[-–,]?\s*\b(ltda|limitada|eireli|epp|me|s\/?a|sociedade empresaria unipessoal)\.?\s*$/i,
  /\s+(e\s+)?(com(ercio|\.)?\s+)?(e\s+)?(servicos|serviços)\s+automotivos\s*$/i,
  /\s+(com(ercio|\.)?\s+)?(varejista\s+)?(de\s+)?(combustiveis|combustíveis)(\s+e\s+\w+)?\s*$/i,
  /\s+(com(ercio|\.)?|e)\s*$/i,
  /\s+com(ercio|\.)?\s+(e\s+\w+\s+)?de\s+.*$/i,
  /\s+comercio\s+e\s+industria\s*$/i,
];

/** Nome para a vitrine: sem "Ltda", "Comércio de Combustíveis" e afins. */
export function nomeCurto(nome: string): string {
  let curto = nome.trim();
  for (let i = 0; i < 4; i++) {
    const antes = curto;
    for (const sufixo of SUFIXOS) curto = curto.replace(sufixo, "");
    if (curto === antes) break;
  }
  curto = curto.replace(/[\s&,-]+$/, "");
  // "Auto Posto Novo Milenio" -> "Novo Milenio": na lista, todo mundo é posto.
  const semPrefixo = curto.replace(/^(auto\s+)?posto\s+(?!(de|da|do|e)\s)/i, "");
  if (semPrefixo.length >= 4) curto = semPrefixo;
  const final = titulo(curto.length >= 3 ? curto : nome);
  return final.replace(/\b(I{2,3})\b/gi, (r) => r.toUpperCase());
}

/** Bairro e cidade, para a segunda linha da lista. */
export function ondeFica(posto: Posto, comCidade = true): string {
  const { bairro, municipio } = posto.endereco;
  return [bairro && titulo(bairro), comCidade && municipio].filter(Boolean).join(" · ");
}

/** Abre a rota no Google Maps: pelo ponto, quando ele é exato; senão pelo endereço. */
export function linkRota(posto: Posto): string {
  const params = new URLSearchParams({ api: "1" });
  const exato = posto.local && ["posto", "endereco", "manual"].includes(posto.local.precisao);
  if (exato) {
    params.set("destination", `${posto.local!.lat},${posto.local!.lon}`);
  } else {
    const e = posto.endereco;
    params.set("destination", `${titulo(e.logradouro)}, ${e.numero} - ${e.municipio}, SP`);
  }
  return `https://www.google.com/maps/dir/?${params}`;
}

export interface Ponto {
  lat: number;
  lon: number;
}

export function distanciaKm(a: Ponto, b: Ponto): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function formatarDistancia(km: number): string {
  if (km < 1) return `${Math.max(100, Math.round(km * 10) * 100)} m`;
  return `${km.toFixed(1).replace(".", ",")} km`;
}

/** Raio do destaque "mais barato perto de você". */
export const RAIO_PERTO_KM = 5;

/** O mais barato a até `raio` km da origem, numa lista já ordenada por preço. */
export function maisBaratoPerto(
  ordenados: Posto[],
  origem: Ponto,
  raio = RAIO_PERTO_KM,
): Posto | undefined {
  return ordenados.find((p) => p.local && distanciaKm(origem, p.local) <= raio);
}

/** Mesma lista, do mais perto ao mais longe; postos sem local vão para o fim. */
export function porDistancia(postos: Posto[], origem: Ponto): Posto[] {
  const d = (p: Posto) => (p.local ? distanciaKm(origem, p.local) : Number.POSITIVE_INFINITY);
  return [...postos].sort((a, b) => d(a) - d(b));
}

/** Faixa de preço em palavras, para quem não distingue as cores. */
export const NOMES_FAIXA: Record<Faixa, string> = {
  barato: "entre os mais baratos",
  medio: "preço na média",
  caro: "entre os mais caros",
};
