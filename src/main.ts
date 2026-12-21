import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import L from "leaflet";
import "./style.css";
import { carregarDados, formatarData } from "./dados";
import { criarMapa, desenharPostos } from "./mapa";

const status = document.getElementById("atualizacao")!;
const mapa = criarMapa(document.getElementById("mapa")!);
const camada = L.layerGroup().addTo(mapa);

carregarDados()
  .then((dados) => {
    desenharPostos(mapa, camada, dados.postos, "gasolina_comum");
    const semana = dados.semanas[0];
    status.textContent = semana?.fim
      ? `Pesquisa ANP até ${formatarData(semana.fim)} · ${dados.postos.length} postos`
      : `${dados.postos.length} postos`;
  })
  .catch((erro: unknown) => {
    status.textContent = "Não foi possível carregar os preços. Tente recarregar a página.";
    status.classList.add("atualizacao--erro");
    console.error(erro);
  });
