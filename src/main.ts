import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import L from "leaflet";
import "./style.css";
import {
  CIDADES,
  type Combustivel,
  type Dados,
  NOMES_COMBUSTIVEL,
  type Posto,
  nomeBandeira,
  TANQUE_LITROS,
  carregarDados,
  escapar,
  combustiveisDisponiveis,
  faixasDePreco,
  formatarData,
  formatarPreco,
  ranking,
  resumir,
  semPreco,
  titulo,
} from "./dados";
import { criarMapa, desenharPostos, focar } from "./mapa";

const status = document.getElementById("atualizacao")!;
const listaEl = document.getElementById("ranking")!;
const tituloLista = document.getElementById("titulo-lista")!;
const resumoEl = document.getElementById("resumo")!;
const semPrecoEl = document.getElementById("sem-preco") as HTMLDetailsElement;
const semPrecoResumo = document.getElementById("sem-preco-resumo")!;
const semPrecoLista = document.getElementById("sem-preco-lista")!;
const combustiveisEl = document.getElementById("combustiveis")!;
const cidadesEl = document.getElementById("cidades")!;

const mapa = criarMapa(document.getElementById("mapa")!);
const camada = L.layerGroup().addTo(mapa);

interface Estado {
  combustivel: Combustivel;
  cidade: string | null;
}

function lerEstado(disponiveis: Combustivel[]): Estado {
  const params = new URLSearchParams(location.search);
  const combustivel = params.get("combustivel") as Combustivel | null;
  const cidade = params.get("cidade");
  return {
    combustivel:
      combustivel && disponiveis.includes(combustivel) ? combustivel : disponiveis[0],
    cidade: cidade && (CIDADES as readonly string[]).includes(cidade) ? cidade : null,
  };
}

function gravarEstado(estado: Estado): void {
  const params = new URLSearchParams();
  params.set("combustivel", estado.combustivel);
  if (estado.cidade) params.set("cidade", estado.cidade);
  history.replaceState(null, "", `?${params}`);
}

function botoesDeOpcao<T extends string>(
  alvo: HTMLElement,
  nome: string,
  opcoes: { valor: T; rotulo: string }[],
  atual: T,
  aoEscolher: (valor: T) => void,
): void {
  alvo.replaceChildren(
    ...opcoes.map(({ valor, rotulo }) => {
      const label = document.createElement("label");
      label.className = "opcao";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = nome;
      input.value = valor;
      input.checked = valor === atual;
      input.addEventListener("change", () => aoEscolher(valor));
      label.append(input, document.createTextNode(rotulo));
      return label;
    }),
  );
}

function renderizar(dados: Dados, estado: Estado): void {
  gravarEstado(estado);
  const ordenados = ranking(dados.postos, estado.combustivel, estado.cidade);
  const faixas = faixasDePreco(ordenados, estado.combustivel);
  const faltando = semPreco(dados.postos, estado.combustivel, estado.cidade);
  const marcadores = desenharPostos(
    mapa,
    camada,
    ordenados,
    estado.combustivel,
    faixas,
    faltando,
  );
  renderizarSemPreco(faltando, marcadores, estado.combustivel);

  tituloLista.textContent = `${NOMES_COMBUSTIVEL[estado.combustivel]} · ${
    estado.cidade ?? "toda a Baixada"
  }`;

  const resumo = resumir(ordenados, estado.combustivel);
  const quantos = `${ordenados.length} ${
    ordenados.length === 1 ? "posto pesquisado" : "postos pesquisados"
  } pela ANP, do mais barato ao mais caro.`;
  resumoEl.innerHTML = resumo
    ? `${quantos} A diferença entre o primeiro e o último é de <strong>${formatarPreco(
        resumo.diferenca,
      )}</strong>${
        resumo.economiaTanque !== null
          ? ` por litro, ou <strong>${formatarPreco(resumo.economiaTanque)}</strong> num tanque de ${TANQUE_LITROS} litros.`
          : "."
      }`
    : quantos;

  if (ordenados.length === 0) {
    const vazio = document.createElement("li");
    vazio.className = "ranking__vazio";
    vazio.textContent = "Nenhum posto pesquisado pela ANP vende este combustível aqui.";
    listaEl.replaceChildren(vazio);
    return;
  }

  listaEl.replaceChildren(
    ...ordenados.map((posto) => {
      const preco = posto.precos[estado.combustivel]!;
      const marcador = marcadores.get(posto.cnpj);
      const item = linhaDoPosto(
        marcador,
        `<span class="item__preco">${formatarPreco(preco.valor)}</span>
        <span class="item__nome">${escapar(titulo(posto.nome))}</span>
        <span class="item__endereco">${escapar(
          titulo(`${posto.endereco.logradouro}, ${posto.endereco.numero}`),
        )} · ${escapar(posto.endereco.municipio)}</span>
        <span class="item__data">Coleta em ${formatarData(preco.data)}</span>
        ${marcador ? "" : '<span class="item__aviso">Sem localização no mapa</span>'}`,
      );
      item.className = `item item--${faixas.get(posto.cnpj)}`;
      return item;
    }),
  );
}

function linhaDoPosto(marcador: L.Marker | undefined, conteudo: string): HTMLLIElement {
  const item = document.createElement("li");
  if (marcador) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "item__botao";
    botao.innerHTML = conteudo;
    botao.addEventListener("click", () => {
      focar(mapa, marcador);
      document.getElementById("mapa")!.scrollIntoView({ block: "nearest" });
    });
    item.append(botao);
  } else {
    item.innerHTML = `<div class="item__botao">${conteudo}</div>`;
  }
  return item;
}

function renderizarSemPreco(
  postos: Posto[],
  marcadores: Map<string, L.Marker>,
  combustivel: Combustivel,
): void {
  semPrecoEl.hidden = postos.length === 0;
  semPrecoResumo.textContent = `${postos.length} ${
    postos.length === 1 ? "posto" : "postos"
  } sem preço de ${NOMES_COMBUSTIVEL[combustivel].toLowerCase()} na pesquisa da ANP`;
  semPrecoLista.replaceChildren(
    ...postos.map((posto) => {
      const marcador = marcadores.get(posto.cnpj);
      const item = linhaDoPosto(
        marcador,
        `<span class="item__nome">${escapar(titulo(posto.nome))}</span>
        <span class="item__endereco">${escapar(
          titulo(`${posto.endereco.logradouro}, ${posto.endereco.numero}`),
        )} · ${escapar(posto.endereco.municipio)}</span>
        <span class="item__data">${escapar(nomeBandeira(posto.bandeira))}</span>
        ${marcador ? "" : '<span class="item__aviso">Sem localização no mapa</span>'}`,
      );
      item.className = "item item--sem-preco";
      return item;
    }),
  );
}

function iniciar(dados: Dados): void {
  const disponiveis = combustiveisDisponiveis(dados.postos);
  const estado = lerEstado(disponiveis);

  botoesDeOpcao(
    combustiveisEl,
    "combustivel",
    disponiveis.map((c) => ({ valor: c, rotulo: NOMES_COMBUSTIVEL[c] })),
    estado.combustivel,
    (valor) => {
      estado.combustivel = valor;
      renderizar(dados, estado);
    },
  );
  botoesDeOpcao(
    cidadesEl,
    "cidade",
    [{ valor: "", rotulo: "Todas" }, ...CIDADES.map((c) => ({ valor: c, rotulo: c }))],
    estado.cidade ?? "",
    (valor) => {
      estado.cidade = valor || null;
      renderizar(dados, estado);
    },
  );

  const semana = dados.semanas[0];
  const comPreco = dados.postos.filter((p) => Object.keys(p.precos).length > 0).length;
  const contagem = `${dados.postos.length} postos, ${comPreco} com preço`;
  status.textContent = semana?.fim
    ? `Pesquisa ANP até ${formatarData(semana.fim)} · ${contagem}`
    : contagem;
  renderizar(dados, estado);
}

carregarDados()
  .then(iniciar)
  .catch((erro: unknown) => {
    status.textContent = "Não foi possível carregar os preços. Tente recarregar a página.";
    status.classList.add("atualizacao--erro");
    console.error(erro);
  });
