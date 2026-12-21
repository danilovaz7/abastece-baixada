/** Leitura e gravação dos arquivos guardados no Vercel Blob (privado). */
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { type Relato, lerArquivo } from "./relatos.js";

const ARQUIVO = "relatos.json";
const BLOQUEADOS = "bloqueados.json";

async function lerTexto(nome: string): Promise<{ texto: string | null; etag: string | null }> {
  const resultado = await get(nome, { access: "private", useCache: false });
  if (!resultado || resultado.statusCode !== 200) return { texto: null, etag: null };
  return { texto: await new Response(resultado.stream).text(), etag: resultado.blob.etag };
}

async function gravarTexto(nome: string, texto: string, etag: string | null): Promise<void> {
  await put(nome, texto, {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    cacheControlMaxAge: 60,
    ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
  });
}

export async function ler(): Promise<{ relatos: Relato[]; etag: string | null }> {
  const { texto, etag } = await lerTexto(ARQUIVO);
  return { relatos: texto ? lerArquivo(texto) : [], etag };
}

export async function gravar(relatos: Relato[], etag: string | null): Promise<void> {
  await gravarTexto(ARQUIVO, JSON.stringify(relatos), etag);
}

/** Hashes de quem a moderação bloqueou. Nunca IPs. */
export async function lerBloqueados(): Promise<Set<string>> {
  const { texto } = await lerTexto(BLOQUEADOS);
  return new Set(lerLista(texto));
}

export async function bloquear(autores: Iterable<string>): Promise<number> {
  for (let tentativa = 0; ; tentativa++) {
    const { texto, etag } = await lerTexto(BLOQUEADOS);
    const lista = new Set(lerLista(texto));
    const antes = lista.size;
    for (const a of autores) lista.add(a);
    if (lista.size === antes) return 0;
    try {
      await gravarTexto(BLOQUEADOS, JSON.stringify([...lista]), etag);
      return lista.size - antes;
    } catch (erro) {
      if (!conflito(erro) || tentativa >= 3) throw erro;
    }
  }
}

function lerLista(texto: string | null): string[] {
  if (!texto) return [];
  try {
    const dados = JSON.parse(texto) as unknown;
    return Array.isArray(dados) ? dados.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Outra gravação chegou antes: vale ler de novo e tentar outra vez. */
export function conflito(erro: unknown): boolean {
  return (
    erro instanceof BlobPreconditionFailedError ||
    (erro instanceof Error && /already exists/i.test(erro.message))
  );
}

export function json(corpo: unknown, status = 200, cache = "no-store"): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache },
  });
}
