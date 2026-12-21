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

USER_AGENT = "abastece-baixada/0.1 (+https://github.com/danilovaz7/abastece-baixada)"
TENTATIVAS = 3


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

    postos = montar_postos(pd.concat(registros, ignore_index=True))
    return {
        "fonte": {
            "nome": "ANP - Levantamento de Preços de Combustíveis",
            "url": PAGINA_LPC,
            "credito": "Dados: Agência Nacional do Petróleo, Gás Natural e Biocombustíveis (ANP)",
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
    print(f"{len(dados['postos'])} postos gravados em {args.saida}", file=sys.stderr)
    for cidade, total in sorted(por_cidade.items()):
        print(f"  {cidade}: {total}", file=sys.stderr)
    if dados["descartes"]:
        print(f"Linhas descartadas: {dados['descartes']}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
