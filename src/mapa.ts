import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  type Combustivel,
  type Faixa,
  type Posto,
  NOMES_COMBUSTIVEL,
  escapar,
  faixasDePreco,
  nomeBandeira,
  espalhar,
  formatarData,
  linkCorrecao,
  haQuanto,
  formatarEndereco,
  formatarPreco,
  titulo,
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

function popup(posto: Posto, destaque: Combustivel): string {
  const linhas = (Object.keys(NOMES_COMBUSTIVEL) as Combustivel[])
    .filter((c) => posto.precos[c])
    .map((c) => {
      const p = posto.precos[c]!;
      const classe = c === destaque ? ' class="destaque"' : "";
      const origem = p.informado
        ? `<span class="selo">usuário</span> ${haQuanto(p.data)}`
        : `ANP ${formatarData(p.data)}`;
      return `<tr${classe}><th scope="row">${NOMES_COMBUSTIVEL[c]}</th><td>${formatarPreco(p.valor)}</td><td>${origem}</td></tr>`;
    })
    .join("");
  const aviso = posto.local ? AVISO_PRECISAO[posto.local.precisao] : undefined;
  return `
    <article class="ficha">
      <h2>${escapar(titulo(posto.nome))}</h2>
      <p class="ficha__bandeira">${escapar(nomeBandeira(posto.bandeira))}</p>
      <p>${escapar(formatarEndereco(posto))}</p>
      ${
        linhas
          ? `<table>
        <thead><tr><th scope="col">Combustível</th><th scope="col">Preço</th><th scope="col">Fonte</th></tr></thead>
        <tbody>${linhas}</tbody>
      </table>`
          : '<p class="ficha__sem-preco">A ANP não pesquisou preços deste posto nas últimas 4 semanas. Sabe o preço? Informe abaixo.</p>'
      }
      <p class="ficha__aviso">${aviso ? `${aviso} ` : ""}<a href="${escapar(linkCorrecao(posto))}" target="_blank" rel="noopener">Local errado ou posto fechado?</a></p>
      ${formularioInformar(posto, destaque, !linhas)}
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

export function criarMapa(elemento: HTMLElement): L.Map {
  const mapa = L.map(elemento, { zoomControl: true }).setView(CENTRO_BAIXADA, 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Preços: ANP e usuários',
  }).addTo(mapa);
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
      title: `${titulo(posto.nome)}: sem preço de ${NOMES_COMBUSTIVEL[combustivel].toLowerCase()}`,
      keyboard: true,
    })
      .bindPopup(popup(posto, combustivel), { maxWidth: 320 })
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
      title: `${titulo(posto.nome)}: ${formatarPreco(posto.precos[combustivel]!.valor)}`,
      keyboard: true,
    })
      .bindPopup(popup(posto, combustivel), { maxWidth: 320 })
      .addTo(camada);
    marcadores.set(posto.cnpj, marcador);
  }
  if (pontos.length) mapa.fitBounds(L.latLngBounds(pontos), { padding: [32, 32] });
  return marcadores;
}

export function focar(mapa: L.Map, marcador: L.Marker): void {
  const animar = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  mapa.setView(marcador.getLatLng(), Math.max(mapa.getZoom(), 15), { animate: animar });
  marcador.openPopup();
}
