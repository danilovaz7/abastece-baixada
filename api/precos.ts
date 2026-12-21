import { createHash } from "node:crypto";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import dados from "../public/data/postos.json" with { type: "json" };
import {
  LIMITE_POR_DIA,
  type Relato,
  acrescentar,
  enviosNasUltimas24h,
  lerArquivo,
  montarReferencia,
  podar,
  publicar,
  validarEnvio,
} from "./_lib/relatos.js";

const ARQUIVO = "relatos.json";
const TAMANHO_MAXIMO = 2048;
const referencia = montarReferencia(dados.postos);

async function ler(): Promise<{ relatos: Relato[]; etag: string | null }> {
  const resultado = await get(ARQUIVO, { access: "private", useCache: false });
  if (!resultado || resultado.statusCode !== 200) return { relatos: [], etag: null };
  const texto = await new Response(resultado.stream).text();
  return { relatos: lerArquivo(texto), etag: resultado.blob.etag };
}

async function gravar(relatos: Relato[], etag: string | null): Promise<void> {
  await put(ARQUIVO, JSON.stringify(relatos), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    cacheControlMaxAge: 60,
    ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
  });
}

function json(corpo: unknown, status = 200, cache = "no-store"): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache },
  });
}

function autorDe(request: Request): string {
  const ip =
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "desconhecido";
  const sal = process.env.SALT_IP ?? "";
  return createHash("sha256").update(`${sal}|${ip}`).digest("hex");
}

/** Cache curto na própria instância, para poupar leituras do armazenamento. */
let cache: { ate: number; corpo: ReturnType<typeof publicar> } | null = null;

export async function GET(): Promise<Response> {
  try {
    const agora = new Date();
    if (!cache || cache.ate < agora.getTime()) {
      const { relatos } = await ler();
      cache = { ate: agora.getTime() + 60_000, corpo: publicar(relatos, agora) };
    }
    return json(cache.corpo, 200, "public, s-maxage=120, stale-while-revalidate=600");
  } catch (erro) {
    console.error("Falha ao ler os preços informados", erro);
    return json({ erro: "Preços informados indisponíveis no momento." }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return json({ erro: "Envio inválido." }, 415);
  }
  const texto = await request.text();
  if (texto.length > TAMANHO_MAXIMO) return json({ erro: "Envio grande demais." }, 413);

  let corpo: unknown;
  try {
    corpo = JSON.parse(texto);
  } catch {
    return json({ erro: "Envio inválido." }, 400);
  }

  const validacao = validarEnvio(corpo, referencia);
  if (!validacao.ok) {
    // Para robôs, finge que deu certo e não grava nada.
    if (validacao.silencioso) return json({ ok: true });
    return json({ erro: validacao.erro }, 422);
  }

  const autor = autorDe(request);
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    try {
      const agora = new Date();
      const { relatos, etag } = await ler();
      const vigentes = podar(relatos, agora);
      if (enviosNasUltimas24h(vigentes, autor, agora) >= LIMITE_POR_DIA) {
        return json(
          { erro: `Você já enviou ${LIMITE_POR_DIA} preços hoje. Obrigado! Tente amanhã.` },
          429,
        );
      }
      const novo: Relato = {
        cnpj: validacao.cnpj,
        combustivel: validacao.combustivel,
        valor: validacao.valor,
        em: agora.toISOString(),
        autor,
      };
      const atualizados = acrescentar(vigentes, novo, agora);
      await gravar(atualizados, etag);
      const publico = publicar(atualizados, agora);
      cache = { ate: agora.getTime() + 60_000, corpo: publico };
      return json({ ok: true, posto: publico[validacao.cnpj] ?? {} }, 201);
    } catch (erro) {
      const conflito =
        erro instanceof BlobPreconditionFailedError ||
        (erro instanceof Error && /already exists/i.test(erro.message));
      if (conflito && tentativa < 3) continue;
      console.error("Falha ao gravar preço informado", erro);
      return json({ erro: "Não foi possível salvar agora. Tente de novo em instantes." }, 503);
    }
  }
  return json({ erro: "Não foi possível salvar agora. Tente de novo em instantes." }, 503);
}
