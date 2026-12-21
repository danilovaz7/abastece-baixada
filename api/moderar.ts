/**
 * Moderação dos preços informados, só para quem tem o MODERACAO_TOKEN.
 * GET lista o que está vigente; POST apaga os envios de um posto e, se pedido, bloqueia quem enviou.
 * Usado pela Action "Moderar preços" (.github/workflows/moderar-precos.yml).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { bloquear, conflito, gravar, json, ler } from "./_lib/armazenamento.js";
import { COMBUSTIVEIS, type Combustivel, podar, remover, resumoModeracao } from "./_lib/relatos.js";

function autorizado(request: Request): boolean {
  const segredo = process.env.MODERACAO_TOKEN ?? "";
  if (segredo.length < 32) return false;
  const enviado = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  // Compara resumos de tamanho fixo, em tempo constante.
  const a = createHash("sha256").update(enviado).digest();
  const b = createHash("sha256").update(segredo).digest();
  return timingSafeEqual(a, b);
}

export async function GET(request: Request): Promise<Response> {
  if (!autorizado(request)) return json({ erro: "Não autorizado." }, 401);
  const agora = new Date();
  const { relatos } = await ler();
  return json({ linhas: resumoModeracao(podar(relatos, agora), agora) });
}

export async function POST(request: Request): Promise<Response> {
  if (!autorizado(request)) return json({ erro: "Não autorizado." }, 401);
  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ erro: "Envio inválido." }, 400);
  }
  const cnpj = typeof corpo.cnpj === "string" ? corpo.cnpj.replace(/\D/g, "") : "";
  if (cnpj.length !== 14) return json({ erro: "Informe o CNPJ do posto (14 dígitos)." }, 422);
  let combustivel: Combustivel | undefined;
  if (corpo.combustivel !== undefined && corpo.combustivel !== "todos") {
    if (!COMBUSTIVEIS.includes(corpo.combustivel as Combustivel)) {
      return json({ erro: "Combustível inválido." }, 422);
    }
    combustivel = corpo.combustivel as Combustivel;
  }

  for (let tentativa = 0; tentativa < 4; tentativa++) {
    try {
      const { relatos, etag } = await ler();
      const { restantes, removidos } = remover(relatos, cnpj, combustivel);
      if (removidos.length) await gravar(restantes, etag);
      const bloqueados =
        corpo.bloquear === true ? await bloquear(new Set(removidos.map((r) => r.autor))) : 0;
      return json({ removidos: removidos.length, bloqueados });
    } catch (erro) {
      if (conflito(erro) && tentativa < 3) continue;
      console.error("Falha na moderação", erro);
      return json({ erro: "Não foi possível gravar agora." }, 503);
    }
  }
  return json({ erro: "Não foi possível gravar agora." }, 503);
}
