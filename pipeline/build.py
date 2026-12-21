"""Gera public/data/postos.json a partir das últimas semanas do LPC da ANP.

Uso: python -m pipeline.build [--semanas 4] [--saida public/data/postos.json]
"""

from __future__ import annotations

import argparse
import io
import json
import sys
import time
import urllib.request
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from pipeline.anp import PAGINA_LPC, Semana, ler_planilha, links_semanais, montar_postos, normalizar
from pipeline.cadastro import URL_CADASTRO, ler_cadastro, unir
from pipeline.geocode import Geocodificador, buscador_nominatim, sem_acento
from pipeline.osm import aplicar, buscador_caixas, carregar

USER_AGENT = "abastece-baixada/0.1 (+https://github.com/danilovaz7/abastece-baixada)"
TENTATIVAS = 3
CACHE_GEO = Path("data/geocache.json")
GEO_MANUAL = Path("data/geo_manual.json")
CACHE_OSM = Path("data/osm_postos.json")
OSM_SEM_PAR = Path("data/osm_sem_par.json")


def baixar(url: str) -> bytes:
    for tentativa in range(1, TENTATIVAS + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=120) as resp:
                return resp.read()
        except OSError as erro:
            if tentativa == TENTATIVAS:
                raise RuntimeError(f"Falha ao baixar {url}: {erro}") from erro
            time.sleep(2**tentativa)
    raise AssertionError("inalcançável")


def gerar(semanas: int) -> dict:
    html = baixar(PAGINA_LPC).decode("utf-8", errors="replace")
    links = links_semanais(html, semanas)
    if not links:
        raise RuntimeError("Nenhuma planilha semanal encontrada na página da ANP")

    registros, descartes = [], Counter()
    usadas: list[Semana] = []
    for semana in links:
        print(f"Baixando {semana.url}", file=sys.stderr)
        resultado = normalizar(ler_planilha(io.BytesIO(baixar(semana.url))))
        registros.append(resultado.registros)
        descartes.update(resultado.descartes)
        usadas.append(semana)

    com_preco = montar_postos(pd.concat(registros, ignore_index=True))
    print("Baixando cadastro de postos", file=sys.stderr)
    cadastro = ler_cadastro(baixar(URL_CADASTRO))
    if len(cadastro) < 50:
        raise RuntimeError(f"Cadastro com só {len(cadastro)} postos: arquivo incompleto?")
    postos = unir(cadastro, com_preco)
    geo = Geocodificador(CACHE_GEO, GEO_MANUAL, buscador_nominatim(USER_AGENT))
    for posto in postos:
        posto["local"] = geo.localizar(posto)
    geo.salvar()

    print("Encaixando os postos no ponto exato do OpenStreetMap", file=sys.stderr)
    estacoes = carregar(CACHE_OSM, buscador_caixas(USER_AGENT))
    sobras = aplicar(postos, estacoes)
    cidades = {sem_acento(p["endereco"]["municipio"]) for p in postos}
    sem_par = [e for e in sobras if sem_acento(e["cidade"]) in cidades]
    # Postos do OSM sem par no cadastro da ANP: podem estar fechados ou com outro CNPJ.
    # Ficam numa lista para revisão manual; não vão para o mapa.
    OSM_SEM_PAR.write_text(
        json.dumps(sem_par, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    return {
        "fonte": {
            "nome": "ANP - Levantamento de Preços de Combustíveis",
            "url": PAGINA_LPC,
            "credito": "Dados: Agência Nacional do Petróleo, Gás Natural e Biocombustíveis (ANP)",
        },
        "cadastro": {
            "nome": "ANP - Dados cadastrais dos revendedores varejistas",
            "url": URL_CADASTRO,
        },
        "geocodificacao": {
            "nome": "OpenStreetMap (postos mapeados) e Nominatim (endereços)",
            "credito": "Localização: © colaboradores do OpenStreetMap (ODbL)",
        },
        "geradoEm": datetime.now(UTC).isoformat(timespec="seconds"),
        "semanas": [
            {
                "inicio": s.inicio.isoformat() if s.inicio else None,
                "fim": s.fim.isoformat() if s.fim else None,
                "url": s.url,
            }
            for s in usadas
        ],
        "descartes": dict(descartes),
        "postos": postos,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--semanas", type=int, default=4)
    parser.add_argument("--saida", type=Path, default=Path("public/data/postos.json"))
    args = parser.parse_args()

    dados = gerar(args.semanas)
    args.saida.parent.mkdir(parents=True, exist_ok=True)
    args.saida.write_text(json.dumps(dados, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    por_cidade = Counter(p["endereco"]["municipio"] for p in dados["postos"])
    com_preco = sum(1 for p in dados["postos"] if p["precos"])
    print(
        f"{len(dados['postos'])} postos gravados em {args.saida} ({com_preco} com preço)",
        file=sys.stderr,
    )
    for cidade, total in sorted(por_cidade.items()):
        print(f"  {cidade}: {total}", file=sys.stderr)
    sem_local = [p for p in dados["postos"] if not p["local"]]
    precisao = Counter(p["local"]["precisao"] for p in dados["postos"] if p["local"])
    print(f"Localização: {dict(precisao)}; sem localização: {len(sem_local)}", file=sys.stderr)
    sem_par = json.loads(OSM_SEM_PAR.read_text("utf-8"))
    print(f"Postos do OSM sem par na ANP: {len(sem_par)} (ver {OSM_SEM_PAR})", file=sys.stderr)
    for p in sem_local:
        e = p["endereco"]
        print(f"  {p['cnpj']} {e['logradouro']}, {e['numero']} - {e['municipio']}", file=sys.stderr)
    if dados["descartes"]:
        print(f"Linhas descartadas: {dados['descartes']}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
