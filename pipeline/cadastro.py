"""Cadastro de revendedores varejistas de combustíveis automotivos (dados abertos da ANP).

Traz todos os postos autorizados, com ou sem preço na pesquisa semanal.
"""

from __future__ import annotations

import io
import re

import pandas as pd

from pipeline.anp import MUNICIPIOS

URL_CADASTRO = (
    "https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos/arquivos/"
    "arquivos-dados-cadastrais-dos-revendedores-varejistas-de-combustiveis-automotivos/"
    "dados-cadastrais-revendedores-varejistas-combustiveis-automoveis.csv"
)

COLUNAS = {"RAZAOSOCIAL", "CNPJ", "ENDERECO", "COMPLEMENTO", "BAIRRO", "CEP", "UF"}
COLUNAS |= {"MUNICIPIO", "BANDEIRA"}


def _texto(valor: str) -> str:
    return re.sub(r"\s+", " ", valor or "").strip()


def separar_endereco(endereco: str) -> tuple[str, str]:
    """'AVENIDA AFONSO PENA,  227' -> ('AVENIDA AFONSO PENA', '227')."""
    logradouro, _, numero = endereco.rpartition(",")
    if not logradouro:
        return _texto(endereco), ""
    return _texto(logradouro), _texto(numero)


def ler_cadastro(conteudo: bytes) -> list[dict]:
    """Postos das cidades do projeto, no mesmo formato de endereço usado pelo LPC."""
    df = pd.read_csv(io.BytesIO(conteudo), sep=";", dtype=str, keep_default_na=False)
    faltando = COLUNAS - set(df.columns)
    if faltando:
        raise ValueError(f"Colunas ausentes no cadastro: {sorted(faltando)}")

    df = df[(df["UF"].str.strip() == "SP") & df["MUNICIPIO"].str.strip().isin(MUNICIPIOS)]
    postos = []
    for linha in df.to_dict("records"):
        cnpj = re.sub(r"\D", "", linha["CNPJ"]).zfill(14)
        if len(cnpj) != 14:
            continue
        logradouro, numero = separar_endereco(linha["ENDERECO"])
        bandeira = _texto(linha["BANDEIRA"])
        cep = re.sub(r"\D", "", linha["CEP"])
        postos.append(
            {
                "cnpj": cnpj,
                "nome": _texto(linha["RAZAOSOCIAL"]),
                "razaoSocial": _texto(linha["RAZAOSOCIAL"]),
                "bandeira": "BRANCA" if bandeira == "BANDEIRA BRANCA" else bandeira,
                "endereco": {
                    "logradouro": logradouro,
                    "numero": numero,
                    "complemento": _texto(linha["COMPLEMENTO"]),
                    "bairro": _texto(linha["BAIRRO"]),
                    "cep": cep.zfill(8) if cep else "",
                    "municipio": MUNICIPIOS[linha["MUNICIPIO"].strip()],
                    "uf": "SP",
                },
                "precos": {},
            }
        )
    return postos


def unir(cadastro: list[dict], com_preco: list[dict]) -> list[dict]:
    """Junta o cadastro completo com os postos pesquisados pela ANP.

    Para quem está nos dois, vale o registro da pesquisa (nome fantasia e preços), com a
    bandeira do cadastro, que é a autorização atual. Postos pesquisados que não estão no
    cadastro também entram.
    """
    por_cnpj = {p["cnpj"]: p for p in cadastro}
    for posto in com_preco:
        base = por_cnpj.get(posto["cnpj"])
        por_cnpj[posto["cnpj"]] = {**posto, "bandeira": base["bandeira"]} if base else posto
    return sorted(
        por_cnpj.values(), key=lambda p: (p["endereco"]["municipio"], p["nome"], p["cnpj"])
    )
