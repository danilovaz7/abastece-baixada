import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  type Combustivel,
  type Faixa,
  type Posto,
  NOMES_COMBUSTIVEL,
  NOMES_FAIXA,
  escapar,
  faixasDePreco,
  nomeBandeira,
  espalhar,
  formatarData,
  linkCorrecao,
  haQuanto,
  formatarEndereco,
  formatarPreco,
  linkRota,
  nomeCurto,
} from "./dados";

const CENTRO_BAIXADA: L.LatLngExpression = [-23.955, -46.33];

const CAMADA_POR_FAIXA: Record<Faixa, number> = { barato: 1000, medio: 500, caro: 0 };

const AVISO_PRECISAO: Record<string, string> = {
  rua: "Localização aproximada: centro da rua.",
  bairro: "Localização aproximada: centro do bairro.",
};

function icone(posto: Posto, combustivel: Combustivel, faixa: Faixa | undefined): L.DivIcon {
  const preco = posto.precos[combustivel];
  const rotulo = preco ? preco.valor.toFixed(2).replace(".", ",") : "–";
  return L.divIcon({
    className: "",
    html: `<span class="etiqueta etiqueta--${faixa ?? "sem"}${preco?.informado ? " etiqueta--informado" : ""}">${rotulo}</span>`,
    iconSize: [52, 26],
    iconAnchor: [26, 34],
    popupAnchor: [0, -34],
  });
}

function popup(posto: Posto, destaque: Combustivel, faixa?: Faixa): string {
  const preco = posto.precos[destaque];
  const outros = (Object.keys(NOMES_COMBUSTIVEL) as Combustivel[])
    .filter((c) => c !== destaque && posto.precos[c])
    .map((c) => {
      const p = posto.precos[c]!;
      return `<li><span>${NOMES_COMBUSTIVEL[c]}</span><strong>${formatarPreco(p.valor)}</strong></li>`;
    })
    .join("");
  const aviso = posto.local ? AVISO_PRECISAO[posto.local.precisao] : undefined;
  const temPreco = Object.keys(posto.precos).length > 0;
  return `
    <article class="ficha">
      <h2>${escapar(nomeCurto(posto.nome))}</h2>
      <p class="ficha__bandeira">${escapar(nomeBandeira(posto.bandeira))}</p>
      ${
        preco
          ? `<p class="ficha__preco ficha__preco--${faixa ?? "caro"}">${formatarPreco(preco.valor)}</p>
      <p class="ficha__origem">${NOMES_COMBUSTIVEL[destaque]} · ${
        preco.informado
          ? `<span class="selo">usuário</span> ${haQuanto(preco.data)}`
          : `ANP, coleta em ${formatarData(preco.data)}`
      }</p>${
        preco.informado
          ? `
      <p class="contestar"><button type="button" class="contestar__botao" data-cnpj="${escapar(posto.cnpj)}" data-combustivel="${destaque}">Preço errado?</button><span class="contestar__status" role="status"></span></p>`
          : ""
      }`
          : `<p class="ficha__sem-preco">Sem preço de ${NOMES_COMBUSTIVEL[destaque].toLowerCase()} nas últimas semanas.</p>`
      }
      <a class="botao botao--primario ficha__rota" href="${escapar(linkRota(posto))}" target="_blank" rel="noopener">Como chegar</a>
      ${outros ? `<ul class="ficha__outros" aria-label="Outros combustíveis">${outros}</ul>` : ""}
      <p class="ficha__endereco">${escapar(formatarEndereco(posto))}</p>
      ${formularioInformar(posto, destaque, !temPreco)}
      <p class="ficha__aviso">${aviso ? `${aviso} ` : ""}<a href="${escapar(linkCorrecao(posto))}" target="_blank" rel="noopener">Local errado ou posto fechado?</a></p>
    </article>`;
}

function formularioInformar(posto: Posto, destaque: Combustivel, aberto: boolean): string {
  const opcoes = (Object.keys(NOMES_COMBUSTIVEL) as Combustivel[])
    .map(
      (c) =>
        `<option value="${c}"${c === destaque ? " selected" : ""}>${NOMES_COMBUSTIVEL[c]}</option>`,
    )
    .join("");
  const id = `informar-${posto.cnpj}`;
  return `
    <details class="informar"${aberto ? " open" : ""}>
      <summary>Informar preço que você viu</summary>
      <form class="informar__form" data-cnpj="${escapar(posto.cnpj)}" novalidate>
        <label for="${id}-c">Combustível</label>
        <select id="${id}-c" name="combustivel">${opcoes}</select>
        <label for="${id}-v">Preço por litro (m³ no GNV)</label>
        <input id="${id}-v" name="valor" inputmode="decimal" autocomplete="off" placeholder="5,89" maxlength="6" required />
        <div class="isca" aria-hidden="true">
          <label for="${id}-s">Não preencha</label>
          <input id="${id}-s" name="site" tabindex="-1" autocomplete="off" />
        </div>
        <button type="submit">Enviar</button>
        <p class="informar__status" role="status"></p>
        <p class="informar__nota">Anônimo e vale por 7 dias. <a href="/privacidade.html">Privacidade</a></p>
      </form>
    </details>`;
}

const LEGENDA = `
  <details class="legenda" open>
    <summary>O que as cores dizem</summary>
    <ul>
      <li><span class="legenda__amostra etiqueta--barato">5,89</span> Terço mais barato</li>
      <li><span class="legenda__amostra etiqueta--medio">6,19</span> Na média</li>
      <li><span class="legenda__amostra etiqueta--caro">6,59</span> Terço mais caro</li>
      <li><span class="legenda__amostra etiqueta--caro etiqueta--informado">6,09</span> Canto amarelo: informado por usuário</li>
      <li><span class="ponto legenda__ponto"></span> Sem preço deste combustível</li>
    </ul>
  </details>`;

export function criarMapa(elemento: HTMLElement): L.Map {
  const mapa = L.map(elemento, { zoomControl: true }).setView(CENTRO_BAIXADA, 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Preços: ANP e usuários',
  }).addTo(mapa);
  const legenda = new L.Control({ position: "bottomleft" });
  legenda.onAdd = () => {
    const div = L.DomUtil.create("div", "leaflet-control");
    div.innerHTML = LEGENDA;
    L.DomEvent.disableClickPropagation(div);
    // No celular a legenda começa fechada, para não cobrir o mapa.
    if (window.matchMedia("(max-width: 720px)").matches) div.querySelector("details")!.open = false;
    return div;
  };
  legenda.addTo(mapa);
  // Ao abrir o formulário o balão cresce para cima: move o mapa para ele caber na tela.
  mapa.on("popupopen", ({ popup }) => {
    const balao = popup.getElement();
    if (!balao) return;
    const detalhes = balao?.querySelector<HTMLDetailsElement>("details.informar");
    detalhes?.addEventListener("toggle", () => {
      if (detalhes.open) detalhes.scrollIntoView({ block: "nearest" });
      const topo = balao.getBoundingClientRect().top - mapa.getContainer().getBoundingClientRect().top;
      if (topo < 8) mapa.panBy([0, topo - 16]);
    });
  });
  return mapa;
}

const ICONE_SEM_PRECO = L.divIcon({
  className: "",
  html: '<span class="ponto"></span>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
  popupAnchor: [0, -8],
});

export function desenharPostos(
  mapa: L.Map,
  camada: L.LayerGroup,
  postos: Posto[],
  combustivel: Combustivel,
  faixas: Map<string, Faixa> = faixasDePreco(postos, combustivel),
  semPreco: Posto[] = [],
  origem: { lat: number; lon: number } | null = null,
): Map<string, L.Marker> {
  camada.clearLayers();
  const posicoes = espalhar([...postos.filter((p) => p.precos[combustivel]), ...semPreco]);
  const marcadores = new Map<string, L.Marker>();
  const pontos: L.LatLngExpression[] = [];
  for (const posto of semPreco) {
    const ponto = posicoes.get(posto.cnpj);
    if (!ponto) continue;
    pontos.push(ponto);
    const marcador = L.marker(ponto, {
      icon: ICONE_SEM_PRECO,
      zIndexOffset: -1000,
      title: `${nomeCurto(posto.nome)}: sem preço de ${NOMES_COMBUSTIVEL[combustivel].toLowerCase()}`,
      keyboard: true,
    })
      .bindPopup(popup(posto, combustivel), { maxWidth: 300 })
      .addTo(camada);
    marcadores.set(posto.cnpj, marcador);
  }
  for (const posto of postos) {
    const ponto = posicoes.get(posto.cnpj);
    if (!ponto || !posto.precos[combustivel]) continue;
    pontos.push(ponto);
    const faixa = faixas.get(posto.cnpj);
    const marcador = L.marker(ponto, {
      icon: icone(posto, combustivel, faixa),
      zIndexOffset: faixa ? CAMADA_POR_FAIXA[faixa] : 0,
      riseOnHover: true,
      title: `${nomeCurto(posto.nome)}: ${formatarPreco(posto.precos[combustivel]!.valor)}${
        faixa ? `, ${NOMES_FAIXA[faixa]}` : ""
      }${posto.precos[combustivel]!.informado ? ", informado por usuário" : ""}`,
      keyboard: true,
    })
      .bindPopup(popup(posto, combustivel, faixa), { maxWidth: 300 })
      .addTo(camada);
    marcadores.set(posto.cnpj, marcador);
  }
  ultimoEnquadramento = origem
    ? { centro: L.latLng(origem.lat, origem.lon) }
    : pontos.length
      ? { limites: L.latLngBounds(pontos) }
      : null;
  enquadrar(mapa);
  return marcadores;
}

let ultimoEnquadramento: { centro?: L.LatLng; limites?: L.LatLngBounds } | null = null;

/**
 * Enquadra os postos desenhados por último. Com o mapa escondido (modo lista no
 * celular) não há tamanho para calcular: chame de novo quando ele aparecer.
 */
export function enquadrar(mapa: L.Map): void {
  if (!ultimoEnquadramento || mapa.getSize().x === 0) return;
  if (ultimoEnquadramento.centro) mapa.setView(ultimoEnquadramento.centro, 14);
  else if (ultimoEnquadramento.limites) {
    mapa.fitBounds(ultimoEnquadramento.limites, { padding: [32, 32] });
  }
}

export function focar(mapa: L.Map, marcador: L.Marker): void {
  const animar = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  mapa.closePopup();
  // Abre o balão só depois de o mapa parar, para o ajuste automático caber o balão na tela.
  mapa.once("moveend", () => marcador.openPopup());
  mapa.setView(marcador.getLatLng(), Math.max(mapa.getZoom(), 15), { animate: animar });
}

let voce: L.Marker | null = null;

const ICONE_VOCE = L.divIcon({
  className: "",
  html: '<span class="voce"></span>',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

/** Mostra (ou tira, com null) o ponto de onde a pessoa está. */
export function marcarVoce(mapa: L.Map, ponto: { lat: number; lon: number } | null): void {
  voce?.remove();
  voce = null;
  if (!ponto) return;
  voce = L.marker([ponto.lat, ponto.lon], {
    icon: ICONE_VOCE,
    zIndexOffset: 3000,
    interactive: false,
    keyboard: false,
    alt: "Você está aqui",
  }).addTo(mapa);
}
