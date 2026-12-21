import { describe, expect, it } from "vitest";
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
} from "./relatos";

const CNPJ = "12345678000199";
const ref = montarReferencia([
  { cnpj: CNPJ, precos: { gasolina_comum: { valor: 6.0 }, etanol: { valor: 4.5 } } },
  { cnpj: "22222222000122", precos: { gasolina_comum: { valor: 6.2 }, etanol: { valor: 4.4 } } },
  { cnpj: "33333333000133", precos: { gasolina_comum: { valor: 6.4 }, etanol: { valor: 4.6 } } },
]);

const agora = new Date("2026-12-21T12:00:00Z");
const horasAtras = (h: number) => new Date(agora.getTime() - h * 3600_000).toISOString();
const relato = (parcial: Partial<Relato>): Relato => ({
  cnpj: CNPJ,
  combustivel: "gasolina_comum",
  valor: 6.1,
  em: agora.toISOString(),
  autor: "a",
  ...parcial,
});

describe("montarReferencia", () => {
  it("usa a mediana da ANP com tolerância de 35%", () => {
    expect(ref.faixas.gasolina_comum).toEqual({ min: 4.03, max: 8.37 });
  });
  it("usa uma faixa ampla quando a ANP tem poucos preços", () => {
    expect(ref.faixas.gnv).toEqual({ min: 1, max: 20 });
  });
});

describe("validarEnvio", () => {
  it("aceita preço com vírgula e CNPJ formatado", () => {
    expect(
      validarEnvio(
        { cnpj: "12.345.678/0001-99", combustivel: "gasolina_comum", valor: "5,899" },
        ref,
      ),
    ).toEqual({ ok: true, cnpj: CNPJ, combustivel: "gasolina_comum", valor: 5.9 });
  });
  it("recusa em silêncio quando o campo isca vem preenchido", () => {
    expect(
      validarEnvio({ cnpj: CNPJ, combustivel: "etanol", valor: 4.5, site: "x" }, ref),
    ).toMatchObject({ ok: false, silencioso: true });
  });
  it("recusa posto desconhecido, combustível inválido e preço absurdo", () => {
    expect(validarEnvio({ cnpj: "1", combustivel: "etanol", valor: 4 }, ref).ok).toBe(false);
    expect(validarEnvio({ cnpj: CNPJ, combustivel: "querosene", valor: 4 }, ref).ok).toBe(false);
    expect(validarEnvio({ cnpj: CNPJ, combustivel: "etanol", valor: 45 }, ref).ok).toBe(false);
    expect(validarEnvio({ cnpj: CNPJ, combustivel: "etanol", valor: "abc" }, ref).ok).toBe(false);
    expect(validarEnvio(null, ref).ok).toBe(false);
  });
});

describe("limites e retenção", () => {
  it("conta só os envios da pessoa nas últimas 24 horas", () => {
    const relatos = [
      relato({ em: horasAtras(1) }),
      relato({ em: horasAtras(30) }),
      relato({ autor: "b" }),
    ];
    expect(enviosNasUltimas24h(relatos, "a", agora)).toBe(1);
    expect(LIMITE_POR_DIA).toBe(5);
  });
  it("apaga registros com mais de 30 dias", () => {
    const relatos = [relato({ em: horasAtras(24 * 31) }), relato({})];
    expect(podar(relatos, agora)).toHaveLength(1);
  });
  it("novo envio da mesma pessoa no mesmo posto substitui o anterior", () => {
    const antes = [relato({ valor: 61, em: horasAtras(1) }), relato({ autor: "b" })];
    const depois = acrescentar(antes, relato({ valor: 6.1 }), agora);
    expect(depois).toHaveLength(2);
    expect(depois.map((r) => r.valor)).toEqual([6.1, 6.1]);
  });
});

describe("publicar", () => {
  it("mostra a mediana das últimas 24 horas antes do envio mais recente", () => {
    const publico = publicar(
      [
        relato({ valor: 5.0, em: horasAtras(48) }),
        relato({ valor: 6.0, em: horasAtras(10), autor: "b" }),
        relato({ valor: 6.2, em: horasAtras(5), autor: "c" }),
        relato({ valor: 9.9, em: horasAtras(1), autor: "d" }),
      ],
      agora,
    );
    expect(publico[CNPJ].gasolina_comum).toEqual({
      valor: 6.2,
      data: horasAtras(1),
      quantos: 3,
    });
  });
  it("ignora envios com mais de 7 dias", () => {
    expect(publicar([relato({ em: horasAtras(24 * 8) })], agora)).toEqual({});
  });
});

describe("lerArquivo", () => {
  it("descarta conteúdo inválido", () => {
    expect(lerArquivo("não é json")).toEqual([]);
    expect(lerArquivo(JSON.stringify([relato({}), { cnpj: 1 }]))).toHaveLength(1);
  });
});
