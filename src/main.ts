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
  type Informados,
  NOMES_COMBUSTIVEL,
  NOMES_FAIXA,
  type Ponto,
  type Posto,
  RAIO_PERTO_KM,
  distanciaKm,
  formatarDistancia,
  maisBaratoPerto,
  porDistancia,
  nomeBandeira,
  TANQUE_LITROS,
  carregarDados,
  carregarInformados,
  mesclarInformados,
  origemDoPreco,
  escapar,
  formatarData,
  haQuanto,
  linkRota,
  nomeCurto,
  ondeFica,
  combustiveisDisponiveis,
  faixasDePreco,
  formatarPreco,
  ranking,
  resumir,
  semPreco,
} from "./dados";
import { criarMapa, desenharPostos, enquadrar, focar, marcarVoce } from "./mapa";

const status = document.getElementById("atualizacao")!;
const transparenciaEl = document.getElementById("transparencia")!;
const listaEl = document.getElementById("ranking")!;
const tituloLista = document.getElementById("titulo-lista")!;
const resumoEl = document.getElementById("resumo")!;
const destaqueEl = document.getElementById("destaque")!;
const semPrecoEl = document.getElementById("sem-preco") as HTMLDetailsElement;
const semPrecoResumo = document.getElementById("sem-preco-resumo")!;
const semPrecoLista = document.getElementById("sem-preco-lista")!;
const combustiveisEl = document.getElementById("combustiveis")!;
const cidadeEl = document.getElementById("cidade") as HTMLSelectElement;
const pertoEl = document.getElementById("perto") as HTMLButtonElement;
const ordemEl = document.getElementById("ordem")!;
const celular = window.matchMedia("(max-width: 720px)");

const mapa = criarMapa(document.getElementById("mapa")!);
const camada = L.layerGroup().addTo(mapa);

interface Estado {
  combustivel: Combustivel;
  cidade: string | null;
  /** Onde a pessoa está, se ela tocou em "Perto de mim". Fica só no navegador. */
  origem: Ponto | null;
  ordem: "preco" | "distancia";
}

function lerEstado(disponiveis: Combustivel[]): Estado {
  const params = new URLSearchParams(location.search);
  const combustivel = params.get("combustivel") as Combustivel | null;
  const cidade = params.get("cidade");
  return {
    combustivel:
      combustivel && disponiveis.includes(combustivel) ? combustivel : disponiveis[0],
    cidade: cidade && (CIDADES as readonly string[]).includes(cidade) ? cidade : null,
    origem: null,
    ordem: "preco",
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

function renderizar(dados: Dados, estado: Estado): Map<string, L.Marker> {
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
    estado.origem,
  );
  renderizarSemPreco(faltando, marcadores, estado.combustivel);

  const perto = estado.origem ? maisBaratoPerto(ordenados, estado.origem) : undefined;
  const destaque = perto ?? ordenados[0];
  const onde = perto
    ? `a até ${RAIO_PERTO_KM} km de você`
    : `· ${estado.cidade ?? "toda a Baixada"}`;
  const barato = estado.combustivel.startsWith("gasolina") ? "mais barata" : "mais barato";
  tituloLista.textContent = `${NOMES_COMBUSTIVEL[estado.combustivel]} ${barato} ${onde}`;
  renderizarDestaque(destaque, estado, marcadores);
  ordemEl.hidden = !estado.origem;
  for (const botao of ordemEl.querySelectorAll<HTMLButtonElement>("button")) {
    botao.setAttribute("aria-pressed", String(botao.dataset.ordem === estado.ordem));
  }
  const lista =
    estado.origem && estado.ordem === "distancia"
      ? porDistancia(ordenados, estado.origem)
      : ordenados;

  const resumo = resumir(ordenados, estado.combustivel);
  const quantos = `${ordenados.length} ${ordenados.length === 1 ? "posto" : "postos"} com preço`;
  resumoEl.innerHTML = resumo
    ? `${quantos}. Do mais barato ao mais caro, a diferença é de <strong>${formatarPreco(
        resumo.diferenca,
      )}</strong>${
        resumo.economiaTanque !== null
          ? ` por litro, ou <strong>${formatarPreco(resumo.economiaTanque)}</strong> num tanque de ${TANQUE_LITROS} litros.`
          : "."
      }`
    : `${quantos}.`;

  if (ordenados.length === 0) {
    const vazio = document.createElement("li");
    vazio.className = "ranking__vazio";
    vazio.textContent = "Nenhum posto tem preço deste combustível aqui ainda.";
    listaEl.replaceChildren(vazio);
    return marcadores;
  }

  listaEl.replaceChildren(
    ...lista
      .filter((posto) => posto !== destaque)
      .map((posto) => {
      const preco = posto.precos[estado.combustivel]!;
      const marcador = marcadores.get(posto.cnpj);
      const item = linhaDoPosto(
        marcador,
        `<span class="item__preco"><small>R$</small>${preco.valor.toFixed(2).replace(".", ",")}</span>
        <span class="item__nome">${escapar(nomeCurto(posto.nome))}</span>
        <span class="item__onde">${escapar(
          [nomeBandeira(posto.bandeira), ondeFica(posto, !estado.cidade)].join(" · "),
        )}${
          marcador ? "" : " · sem local no mapa"
        }</span>
        <span class="item__data">${
          estado.origem && posto.local
            ? `<strong>${formatarDistancia(distanciaKm(estado.origem, posto.local))}</strong>`
            : `${preco.informado ? '<span class="selo">usuário</span> ' : ""}${haQuanto(preco.data)}`
        }</span>`,
        `${nomeCurto(posto.nome)}, ${formatarPreco(preco.valor)}${
          faixas.get(posto.cnpj) ? `, ${NOMES_FAIXA[faixas.get(posto.cnpj)!]}` : ""
        }${preco.informado ? ", informado por usuário" : ""}`,
      );
      item.className = `item item--${faixas.get(posto.cnpj)}`;
      return item;
    }),
  );
  return marcadores;
}

function mudarModo(modo: "lista" | "mapa", enquadrarPostos = true): void {
  document.body.dataset.modo = modo;
  for (const botao of document.querySelectorAll<HTMLButtonElement>(".alternar button")) {
    botao.setAttribute("aria-pressed", String(botao.dataset.modo === modo));
  }
  if (modo === "mapa") {
    mapa.invalidateSize({ pan: false });
    // Os postos podem ter sido desenhados com o mapa escondido: enquadra com o tamanho real.
    if (enquadrarPostos) enquadrar(mapa);
  }
  window.scrollTo({ top: 0 });
}

function mostrarNoMapa(marcador: L.Marker): void {
  if (celular.matches) mudarModo("mapa", false);
  else document.getElementById("mapa")!.scrollIntoView({ block: "nearest" });
  focar(mapa, marcador);
}

/** O primeiro do ranking, em destaque: preço grande e o caminho até lá. */
function renderizarDestaque(
  posto: Posto | undefined,
  estado: Estado,
  marcadores: Map<string, L.Marker>,
): void {
  if (!posto) {
    destaqueEl.innerHTML = `<p class="destaque__rotulo">Sem preço de ${NOMES_COMBUSTIVEL[
      estado.combustivel
    ].toLowerCase()} aqui ainda. Viu um preço? Abra o posto no mapa e informe.</p>`;
    return;
  }
  const preco = posto.precos[estado.combustivel]!;
  const marcador = marcadores.get(posto.cnpj);
  destaqueEl.innerHTML = `
    <p class="destaque__preco"><small>R$</small>${preco.valor.toFixed(2).replace(".", ",")}<small>${
      preco.unidade.includes("m³") ? "/m³" : "/litro"
    }</small></p>
    <p class="destaque__nome">${escapar(nomeCurto(posto.nome))}</p>
    <p class="destaque__onde">${escapar(ondeFica(posto))}${
      estado.origem && posto.local
        ? ` · <strong>${formatarDistancia(distanciaKm(estado.origem, posto.local))} de você</strong>`
        : ""
    }</p>
    <p class="destaque__data">${preco.informado ? '<span class="selo">usuário</span> ' : ""}${escapar(origemDoPreco(preco))}</p>
    <div class="destaque__acoes">
      <a class="botao botao--primario" href="${escapar(linkRota(posto))}" target="_blank" rel="noopener">Como chegar</a>
      ${marcador ? '<button type="button" class="botao botao--secundario" data-ver-no-mapa>Ver no mapa</button>' : ""}
    </div>`;
  if (marcador) {
    destaqueEl
      .querySelector("[data-ver-no-mapa]")!
      .addEventListener("click", () => mostrarNoMapa(marcador));
  }
}

function linhaDoPosto(
  marcador: L.Marker | undefined,
  conteudo: string,
  rotulo?: string,
): HTMLLIElement {
  const item = document.createElement("li");
  if (marcador) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "item__botao";
    botao.innerHTML = conteudo;
    if (rotulo) botao.setAttribute("aria-label", `${rotulo}. Ver no mapa`);
    botao.addEventListener("click", () => mostrarNoMapa(marcador));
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
  } sem preço de ${NOMES_COMBUSTIVEL[combustivel].toLowerCase()}`;
  semPrecoLista.replaceChildren(
    ...postos.map((posto) => {
      const marcador = marcadores.get(posto.cnpj);
      const item = linhaDoPosto(
        marcador,
        `<span class="item__nome">${escapar(nomeCurto(posto.nome))}</span>
        <span class="item__onde">${escapar(nomeBandeira(posto.bandeira))} · ${escapar(
          ondeFica(posto),
        )}${marcador ? "" : " · sem local no mapa"}</span>`,
        `${nomeCurto(posto.nome)}, sem preço`,
      );
      item.className = "item item--sem-preco";
      return item;
    }),
  );
}

/** De onde vêm os números, sem esconder que a ANP pesquisa só uma amostra. */
function textoTransparencia(dados: Dados): string {
  const daAnp = dados.postos.filter((p) =>
    Object.values(p.precos).some((preco) => preco && !preco.informado),
  ).length;
  const deUsuarios = dados.postos.filter((p) =>
    Object.values(p.precos).some((preco) => preco?.informado),
  ).length;
  const semana = dados.semanas[0];
  const quando = semana?.fim ? `, na semana até ${formatarData(semana.fim)}` : "";
  return `Sobre os dados: a ANP pesquisa uma amostra. Ela trouxe preço de ${daAnp} dos ${
    dados.postos.length
  } postos da região${quando}.${
    deUsuarios
      ? ` Outros preços, de ${deUsuarios} ${deUsuarios === 1 ? "posto" : "postos"}, foram informados por usuários.`
      : ""
  } Os demais aparecem sem preço até alguém informar.`;
}

function iniciar(anp: Dados, informados: Informados): void {
  const dados: Dados = { ...anp, postos: mesclarInformados(anp.postos, informados) };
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
  cidadeEl.replaceChildren(
    ...[["", "Toda a Baixada"], ...CIDADES.map((c) => [c, c])].map(([valor, rotulo]) => {
      const opcao = new Option(rotulo, valor, false, valor === (estado.cidade ?? ""));
      return opcao;
    }),
  );
  cidadeEl.addEventListener("change", () => {
    estado.cidade = cidadeEl.value || null;
    renderizar(dados, estado);
  });

  pertoEl.addEventListener("click", () => {
    if (estado.origem) {
      estado.origem = null;
      estado.ordem = "preco";
      pertoEl.setAttribute("aria-pressed", "false");
      marcarVoce(mapa, null);
      renderizar(dados, estado);
      return;
    }
    if (!("geolocation" in navigator)) {
      resumoEl.textContent = "Seu navegador não informa a localização.";
      return;
    }
    pertoEl.disabled = true;
    pertoEl.querySelector("span")!.textContent = "Localizando…";
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        estado.origem = { lat: coords.latitude, lon: coords.longitude };
        estado.ordem = "distancia";
        pertoEl.disabled = false;
        pertoEl.querySelector("span")!.textContent = "Perto de mim";
        pertoEl.setAttribute("aria-pressed", "true");
        marcarVoce(mapa, estado.origem);
        renderizar(dados, estado);
      },
      (erro) => {
        pertoEl.disabled = false;
        pertoEl.querySelector("span")!.textContent = "Perto de mim";
        resumoEl.textContent =
          erro.code === erro.PERMISSION_DENIED
            ? "Sem permissão para usar sua localização. Libere nas configurações do navegador."
            : "Não foi possível achar sua localização agora.";
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  });

  for (const botao of ordemEl.querySelectorAll<HTMLButtonElement>("button")) {
    botao.addEventListener("click", () => {
      estado.ordem = botao.dataset.ordem as Estado["ordem"];
      renderizar(dados, estado);
    });
  }
  for (const botao of document.querySelectorAll<HTMLButtonElement>(".alternar button")) {
    botao.addEventListener("click", () => mudarModo(botao.dataset.modo as "lista" | "mapa"));
  }

  const atualizarStatus = () => {
    const semana = dados.semanas[0];
    const comPreco = dados.postos.filter((p) => Object.keys(p.precos).length > 0).length;
    const contagem = `${dados.postos.length} postos, ${comPreco} com preço`;
    status.textContent = semana?.fim
      ? `Pesquisa ANP até ${formatarData(semana.fim)} · ${contagem}`
      : contagem;
    transparenciaEl.textContent = textoTransparencia(dados);
  };
  atualizarStatus();
  renderizar(dados, estado);

  ouvirEnvios((cnpj, doPosto) => {
    informados[cnpj] = doPosto;
    dados.postos = mesclarInformados(anp.postos, informados);
    atualizarStatus();
    renderizar(dados, estado).get(cnpj)?.openPopup();
  });
}

/** Envio do formulário "Informar preço" e do "Preço errado?", no balão de cada posto. */
function ouvirEnvios(aoSalvar: (cnpj: string, doPosto: Informados[string]) => void): void {
  document.getElementById("mapa")!.addEventListener("click", async (evento) => {
    const botao = (evento.target as HTMLElement).closest<HTMLButtonElement>(".contestar__botao");
    if (!botao) return;
    const statusEl = botao.parentElement!.querySelector<HTMLElement>(".contestar__status")!;
    const { cnpj, combustivel } = botao.dataset;
    botao.disabled = true;
    statusEl.textContent = "Enviando…";
    try {
      const resposta = await fetch("/api/precos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cnpj, combustivel, errado: true }),
      });
      const corpo = (await resposta.json().catch(() => ({}))) as {
        erro?: string;
        posto?: Informados[string];
      };
      if (!resposta.ok) {
        statusEl.textContent = corpo.erro ?? "Não foi possível enviar agora.";
        botao.disabled = false;
        return;
      }
      botao.hidden = true;
      statusEl.textContent = "Obrigado! Se souber o preço certo, informe abaixo.";
      if (corpo.posto && cnpj) {
        const doPosto = corpo.posto;
        setTimeout(() => aoSalvar(cnpj, doPosto), 1500);
      }
    } catch {
      statusEl.textContent = "Sem conexão. Tente de novo.";
      botao.disabled = false;
    }
  });

  document.getElementById("mapa")!.addEventListener("submit", async (evento) => {
    const form = evento.target as HTMLFormElement;
    if (!form.classList.contains("informar__form")) return;
    evento.preventDefault();
    const statusEl = form.querySelector<HTMLElement>(".informar__status")!;
    const botao = form.querySelector<HTMLButtonElement>("button")!;
    const campos = new FormData(form);
    const valor = String(campos.get("valor") ?? "").trim();
    if (!/^\d{1,2}([.,]\d{1,3})?$/.test(valor)) {
      statusEl.textContent = "Digite o preço, por exemplo 5,89.";
      return;
    }
    botao.disabled = true;
    statusEl.textContent = "Enviando…";
    try {
      const resposta = await fetch("/api/precos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cnpj: form.dataset.cnpj,
          combustivel: campos.get("combustivel"),
          valor,
          site: campos.get("site"),
        }),
      });
      const corpo = (await resposta.json().catch(() => ({}))) as {
        erro?: string;
        posto?: Informados[string];
      };
      if (!resposta.ok) {
        statusEl.textContent = corpo.erro ?? "Não foi possível enviar agora.";
        botao.disabled = false;
        return;
      }
      statusEl.textContent = "Obrigado! Preço enviado.";
      if (corpo.posto && form.dataset.cnpj) {
        const cnpj = form.dataset.cnpj;
        const doPosto = corpo.posto;
        setTimeout(() => aoSalvar(cnpj, doPosto), 900);
      }
    } catch {
      statusEl.textContent = "Sem conexão. Tente de novo.";
      botao.disabled = false;
    }
  });
}

Promise.all([carregarDados(), carregarInformados()])
  .then(([anp, informados]) => iniciar(anp, informados))
  .catch((erro: unknown) => {
    status.textContent = "Não foi possível carregar os preços. Tente recarregar a página.";
    status.classList.add("atualizacao--erro");
    console.error(erro);
  });
