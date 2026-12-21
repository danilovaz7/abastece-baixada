import { describe, expect, it } from "vitest";
import {
  type Posto,
  combustiveisDisponiveis,
  distanciaKm,
  formatarDistancia,
  maisBaratoPerto,
  porDistancia,
  espalhar,
  linkCorrecao,
  linkRota,
  nomeCurto,
  faixasDePreco,
  formatarData,
  formatarPreco,
  haQuanto,
  mesclarInformados,
  origemDoPreco,
  nomeBandeira,
  ranking,
  resumir,
  semPreco,
  titulo,
} from "./dados";

function posto(cnpj: string, gasolina?: number): Posto {
  return {
    cnpj,
    nome: "POSTO",
    razaoSocial: "POSTO LTDA",
    bandeira: "BRANCA",
    endereco: {
      logradouro: "RUA A",
      numero: "1",
      complemento: "",
      bairro: "CENTRO",
      cep: "",
      municipio: "Santos",
      uf: "SP",
    },
    precos:
      gasolina === undefined
        ? {}
        : { gasolina_comum: { valor: gasolina, unidade: "R$ / litro", data: "2026-12-14" } },
    local: null,
  };
}

describe("faixasDePreco", () => {
  it("divide em terços do mais barato ao mais caro", () => {
    const postos = [6.1, 6.2, 6.3, 6.4, 6.5, 6.6].map((v, i) => posto(String(i), v));
    const faixas = faixasDePreco(postos, "gasolina_comum");
    expect([...faixas.values()]).toEqual(["barato", "barato", "medio", "medio", "caro", "caro"]);
  });

  it("mantém empates na mesma faixa e ignora quem não vende", () => {
    const postos = [posto("a", 6.49), posto("b", 6.49), posto("c", 6.99), posto("d")];
    const faixas = faixasDePreco(postos, "gasolina_comum");
    expect(faixas.get("a")).toBe("barato");
    expect(faixas.get("b")).toBe("barato");
    expect(faixas.get("c")).toBe("caro");
    expect(faixas.has("d")).toBe(false);
  });

  it("com um único posto, ele é o mais barato", () => {
    expect(faixasDePreco([posto("a", 6)], "gasolina_comum").get("a")).toBe("barato");
  });

  it("devolve vazio quando ninguém vende o combustível", () => {
    expect(faixasDePreco([posto("a", 6)], "gnv").size).toBe(0);
  });
});

describe("formatação", () => {
  it("formata preço em reais e data em dd/mm/aaaa", () => {
    expect(formatarPreco(6.49).replace(/\s/g, " ")).toBe("R$ 6,49");
    expect(formatarData("2026-12-14")).toBe("14/12/2026");
  });

  it("converte maiúsculas em título com preposições minúsculas", () => {
    expect(titulo("AVENIDA DOUTOR BERNARDINO DE CAMPOS")).toBe(
      "Avenida Doutor Bernardino de Campos",
    );
  });
});

describe("ranking", () => {
  const santos = (cnpj: string, v: number, data = "2026-12-14") => ({
    ...posto(cnpj, v),
    precos: { gasolina_comum: { valor: v, unidade: "R$ / litro", data } },
  });
  const guaruja = (cnpj: string, v: number) => {
    const p = santos(cnpj, v);
    return { ...p, endereco: { ...p.endereco, municipio: "Guarujá" } };
  };

  it("ordena do mais barato ao mais caro e filtra a cidade", () => {
    const postos = [santos("a", 6.5), guaruja("b", 6.1), santos("c", 6.2), posto("d")];
    expect(ranking(postos, "gasolina_comum", null).map((p) => p.cnpj)).toEqual(["b", "c", "a"]);
    expect(ranking(postos, "gasolina_comum", "Santos").map((p) => p.cnpj)).toEqual(["c", "a"]);
  });

  it("no empate, a coleta mais recente vem primeiro", () => {
    const postos = [santos("antigo", 6.2, "2026-12-01"), santos("novo", 6.2, "2026-12-14")];
    expect(ranking(postos, "gasolina_comum", null)[0].cnpj).toBe("novo");
  });

  it("lista só os combustíveis que existem nos dados", () => {
    expect(combustiveisDisponiveis([santos("a", 6)])).toEqual(["gasolina_comum"]);
  });
});

describe("resumir", () => {
  const p = (cnpj: string, v: number, unidade = "R$ / litro") => ({
    ...posto(cnpj),
    precos: { gasolina_comum: { valor: v, unidade, data: "2026-12-14" } },
  });

  it("calcula a diferença por litro e no tanque de 50 litros", () => {
    const r = resumir([p("a", 5.84), p("b", 6.2), p("c", 6.79)], "gasolina_comum");
    expect(r).toEqual({ menor: 5.84, maior: 6.79, diferenca: 0.95, economiaTanque: 47.5 });
  });

  it("não calcula tanque para combustível vendido por m³", () => {
    expect(resumir([p("a", 4, "R$ / m³"), p("b", 5, "R$ / m³")], "gasolina_comum")?.economiaTanque).toBeNull();
  });

  it("precisa de pelo menos dois postos", () => {
    expect(resumir([p("a", 6)], "gasolina_comum")).toBeNull();
  });
});

describe("postos sem preço e bandeiras", () => {
  it("lista quem não vende ou não foi pesquisado, filtrando a cidade", () => {
    const comPreco = posto("a", 6);
    const semNada = { ...posto("b"), nome: "B POSTO" };
    const outraCidade = { ...posto("c"), endereco: { ...posto("c").endereco, municipio: "Guarujá" } };
    expect(semPreco([comPreco, semNada, outraCidade], "gasolina_comum", "Santos").map((p) => p.cnpj)).toEqual(["b"]);
    expect(semPreco([comPreco, semNada, outraCidade], "gasolina_comum", null)).toHaveLength(2);
  });

  it("mostra a marca conhecida do público", () => {
    expect(nomeBandeira("VIBRA")).toBe("Petrobras (Vibra)");
    expect(nomeBandeira("RAIZEN")).toBe("Shell (Raízen)");
    expect(nomeBandeira("NEXTA")).toBe("Nexta");
  });
});

describe("mesclarInformados", () => {
  const base = posto("1", 6.5); // coleta ANP em 2026-12-14 (ver posto())
  it("usa o preço informado quando é mais recente que a coleta da ANP", () => {
    const [p] = mesclarInformados([base], {
      "1": { gasolina_comum: { valor: 6.19, data: "2026-12-20T10:00:00Z", quantos: 2 } },
    });
    expect(p.precos.gasolina_comum).toEqual({
      valor: 6.19,
      unidade: "R$ / litro",
      data: "2026-12-20T10:00:00Z",
      informado: { quantos: 2 },
    });
  });
  it("mantém a ANP quando o informado é mais antigo", () => {
    const [p] = mesclarInformados([base], {
      "1": { gasolina_comum: { valor: 6.19, data: "2026-12-01T10:00:00Z", quantos: 1 } },
    });
    expect(p.precos.gasolina_comum?.valor).toBe(6.5);
  });
  it("dá preço a posto que a ANP não pesquisou", () => {
    const [p] = mesclarInformados([posto("2")], {
      "2": { etanol: { valor: 4.39, data: "2026-12-20T10:00:00Z", quantos: 1 } },
    });
    expect(p.precos.etanol?.valor).toBe(4.39);
  });
});

describe("origemDoPreco", () => {
  const agora = new Date(2026, 11, 21, 15);
  it("descreve a coleta da ANP e o envio de usuários", () => {
    expect(origemDoPreco({ valor: 6, unidade: "", data: "2026-12-14" }, agora)).toBe(
      "Coleta ANP em 14/12/2026",
    );
    expect(
      origemDoPreco(
        { valor: 6, unidade: "", data: new Date(2026, 11, 20, 9).toISOString(), informado: { quantos: 3 } },
        agora,
      ),
    ).toBe("Informado por 3 usuários ontem");
    expect(haQuanto(new Date(2026, 11, 18).toISOString(), agora)).toBe("há 3 dias");
    expect(haQuanto(new Date(2026, 11, 21, 8).toISOString(), agora)).toBe("hoje");
  });
});

describe("espalhar", () => {
  it("separa postos no mesmo ponto e mantém os sozinhos", () => {
    const comLocal = (cnpj: string, lat: number, lon: number): Posto => ({
      ...posto(cnpj),
      local: { lat, lon, precisao: "rua" },
    });
    const pontos = espalhar([
      comLocal("a", -23.9, -46.3),
      comLocal("b", -23.9, -46.3),
      comLocal("c", -23.8, -46.2),
    ]);
    expect(pontos.get("c")).toEqual([-23.8, -46.2]);
    expect(pontos.get("a")).not.toEqual(pontos.get("b"));
    const [lat, lon] = pontos.get("a")!;
    expect(Math.abs(lat + 23.9)).toBeLessThan(0.001);
    expect(Math.abs(lon + 46.3)).toBeLessThan(0.001);
  });
});

describe("linkCorrecao", () => {
  it("abre o formulário do GitHub com o posto preenchido", () => {
    const url = new URL(linkCorrecao(posto("12345678000199")));
    expect(url.pathname).toBe("/danilovaz7/abastece-baixada/issues/new");
    expect(url.searchParams.get("template")).toBe("posto.yml");
    expect(url.searchParams.get("posto")).toContain("12345678000199");
  });
});

describe("nomeCurto", () => {
  it("tira a parte jurídica do nome", () => {
    expect(nomeCurto("AUTO POSTO NOVO MILENIO LTDA")).toBe("Novo Milenio");
    expect(nomeCurto("ESTEVEZ & ESTEVEZ COMERCIO E SERVICOS AUTOMOTIVOS LTDA")).toBe(
      "Estevez & Estevez",
    );
    expect(nomeCurto("TANSER COMERCIO DE COMBUSTIVEIS LTDA - ME")).toBe("Tanser");
    expect(nomeCurto("CCRS AUTO POSTO SOCIEDADE EMPRESARIA UNIPESSOAL LTDA")).toBe(
      "Ccrs Auto Posto",
    );
    expect(nomeCurto("POSTO AGN LTDA")).toBe("Posto Agn");
    expect(nomeCurto("MAFADI COMERCIO DE PRODUTOS AUTOMOTIVOS LTDA")).toBe("Mafadi");
    expect(nomeCurto("GDO PARTICIPACOES S/A")).toBe("Gdo Participacoes");
    expect(nomeCurto("LTDA")).toBe("Ltda");
  });
});

describe("linkRota", () => {
  it("usa o ponto exato ou, se aproximado, o endereço", () => {
    const p = posto("1");
    expect(linkRota({ ...p, local: { lat: -23.9, lon: -46.3, precisao: "posto" } })).toContain(
      "destination=-23.9%2C-46.3",
    );
    expect(linkRota({ ...p, local: { lat: -23.9, lon: -46.3, precisao: "rua" } })).toContain(
      "destination=Rua+A%2C+1+-+Santos%2C+SP",
    );
  });
});

describe("haQuanto com data sem hora", () => {
  it("conta o dia do calendário", () => {
    expect(haQuanto("2026-12-14", new Date(2026, 11, 21, 8))).toBe("há 7 dias");
    expect(haQuanto("2026-12-21", new Date(2026, 11, 21, 23))).toBe("hoje");
  });
});

describe("proximidade", () => {
  const comLocal = (cnpj: string, valor: number, lat: number): Posto => ({
    ...posto(cnpj, valor),
    local: { lat, lon: -46.33, precisao: "posto" },
  });
  const origem = { lat: -23.96, lon: -46.33 };
  const lista = [comLocal("longe", 5.5, -23.6), comLocal("perto", 5.9, -23.961)];

  it("calcula e formata a distância", () => {
    expect(distanciaKm(origem, { lat: -23.97, lon: -46.33 })).toBeCloseTo(1.11, 2);
    expect(formatarDistancia(0.04)).toBe("100 m");
    expect(formatarDistancia(0.46)).toBe("500 m");
    expect(formatarDistancia(2.345)).toBe("2,3 km");
  });
  it("acha o mais barato dentro do raio e ordena por distância", () => {
    expect(maisBaratoPerto(lista, origem)?.cnpj).toBe("perto");
    expect(porDistancia(lista, origem).map((p) => p.cnpj)).toEqual(["perto", "longe"]);
  });
});
