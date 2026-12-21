"""Leitura e normalização do Levantamento de Preços de Combustíveis (LPC) da ANP."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date

import pandas as pd

PAGINA_LPC = (
    "https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/"
    "levantamento-de-precos-de-combustiveis-ultimas-semanas-pesquisadas"
)

MUNICIPIOS = {
    "SANTOS": "Santos",
    "SAO VICENTE": "São Vicente",
    "GUARUJA": "Guarujá",
    "CUBATAO": "Cubatão",
}
ESTADO = "SAO PAULO"

PRODUTOS = {
    "GASOLINA COMUM": "gasolina_comum",
    "GASOLINA ADITIVADA": "gasolina_aditivada",
    "ETANOL": "etanol",
    "DIESEL S10": "diesel_s10",
    "GNV": "gnv",
}

PRECO_MIN = 1.0
PRECO_MAX = 20.0

COLUNAS = {
    "CNPJ": "cnpj",
    "RAZÃO": "razao_social",
    "FANTASIA": "fantasia",
    "ENDEREÇO": "logradouro",
    "NÚMERO": "numero",
    "COMPLEMENTO": "complemento",
    "BAIRRO": "bairro",
    "CEP": "cep",
    "MUNICÍPIO": "municipio",
    "ESTADO": "estado",
    "BANDEIRA": "bandeira",
    "PRODUTO": "produto",
    "UNIDADE DE MEDIDA": "unidade",
    "PREÇO DE REVENDA": "preco",
    "DATA DA COLETA": "data",
}

_LINK_REVENDAS = re.compile(
    r'href="(https://www\.gov\.br/[^"]*/arquivos-lpc/\d{4}/revendas_lpc_[^"]+?\.xlsx)"'
)
_DATAS_NO_NOME = re.compile(r"(\d{4})[_-](\d{2})[_-](\d{2})\D+(\d{4})[_-](\d{2})[_-](\d{2})")


@dataclass(frozen=True)
class Semana:
    url: str
    inicio: date | None
    fim: date | None


@dataclass
class Resultado:
    registros: pd.DataFrame
    descartes: Counter = field(default_factory=Counter)


def links_semanais(html: str, quantidade: int) -> list[Semana]:
    """Links das planilhas por posto, na ordem da página (a mais recente primeiro)."""
    vistos: list[str] = []
    for url in _LINK_REVENDAS.findall(html):
        if url not in vistos:
            vistos.append(url)
    return [_semana(url) for url in vistos[:quantidade]]


def _semana(url: str) -> Semana:
    m = _DATAS_NO_NOME.search(url.rsplit("/", 1)[-1])
    if not m:
        return Semana(url, None, None)
    a = [int(g) for g in m.groups()]
    return Semana(url, date(a[0], a[1], a[2]), date(a[3], a[4], a[5]))


def ler_planilha(origem) -> pd.DataFrame:
    """Lê a planilha localizando a linha de cabeçalho, que vem depois de um bloco de títulos."""
    bruto = pd.read_excel(origem, header=None, dtype=str)
    linha = next(
        (i for i, v in bruto.iloc[:, 0].items() if isinstance(v, str) and v.strip() == "CNPJ"),
        None,
    )
    if linha is None:
        raise ValueError("Cabeçalho com a coluna CNPJ não encontrado na planilha")
    cabecalho = [str(c).strip() for c in bruto.iloc[linha]]
    faltando = set(COLUNAS) - set(cabecalho)
    if faltando:
        raise ValueError(f"Colunas ausentes na planilha: {sorted(faltando)}")
    dados = bruto.iloc[linha + 1 :].copy()
    dados.columns = cabecalho
    return dados[list(COLUNAS)].rename(columns=COLUNAS).reset_index(drop=True)


def _texto(valor) -> str:
    if pd.isna(valor):
        return ""
    return re.sub(r"\s+", " ", str(valor)).strip()


def normalizar(df: pd.DataFrame) -> Resultado:
    """Filtra as cidades e os produtos do projeto e valida cada linha."""
    descartes: Counter = Counter()
    df = df.apply(lambda col: col.map(_texto))

    na_regiao = (df["estado"].str.upper() == ESTADO) & df["municipio"].str.upper().isin(MUNICIPIOS)
    df = df[na_regiao]
    df = df[df["produto"].str.upper().isin(PRODUTOS)]

    linhas = []
    for linha in df.to_dict("records"):
        motivo = _motivo_invalido(linha)
        if motivo:
            descartes[motivo] += 1
            continue
        linhas.append(
            {
                **linha,
                "cnpj": re.sub(r"\D", "", linha["cnpj"]).zfill(14),
                "cep": _cep(linha["cep"]),
                "municipio": MUNICIPIOS[linha["municipio"].upper()],
                "produto": PRODUTOS[linha["produto"].upper()],
                "preco": round(float(linha["preco"].replace(",", ".")), 2),
                "data": pd.to_datetime(linha["data"]).date().isoformat(),
            }
        )
    return Resultado(pd.DataFrame(linhas, columns=list(COLUNAS.values())), descartes)


def _cep(valor: str) -> str:
    digitos = re.sub(r"\D", "", valor)
    return digitos.zfill(8) if digitos else ""


def _motivo_invalido(linha: dict) -> str | None:
    digitos = re.sub(r"\D", "", linha["cnpj"])
    if not 11 <= len(digitos) <= 14:
        return "CNPJ inválido"
    if not linha["logradouro"]:
        return "sem endereço"
    try:
        preco = float(linha["preco"].replace(",", "."))
    except ValueError:
        return "preço não numérico"
    if not PRECO_MIN <= preco <= PRECO_MAX:
        return "preço fora da faixa plausível"
    if pd.isna(pd.to_datetime(linha["data"], errors="coerce")):
        return "data inválida"
    return None


def montar_postos(registros: pd.DataFrame) -> list[dict]:
    """Agrupa por posto mantendo, para cada produto, a coleta mais recente."""
    if registros.empty:
        return []
    recentes = (
        registros.sort_values("data")
        .drop_duplicates(subset=["cnpj", "produto"], keep="last")
        .sort_values(["municipio", "cnpj", "produto"])
    )
    postos = []
    for cnpj, grupo in recentes.groupby("cnpj", sort=False):
        atual = grupo.sort_values("data").iloc[-1]
        postos.append(
            {
                "cnpj": cnpj,
                "nome": atual["fantasia"] or atual["razao_social"],
                "razaoSocial": atual["razao_social"],
                "bandeira": atual["bandeira"],
                "endereco": {
                    "logradouro": atual["logradouro"],
                    "numero": atual["numero"],
                    "complemento": atual["complemento"],
                    "bairro": atual["bairro"],
                    "cep": atual["cep"],
                    "municipio": atual["municipio"],
                    "uf": "SP",
                },
                "precos": {
                    r["produto"]: {"valor": r["preco"], "unidade": r["unidade"], "data": r["data"]}
                    for r in grupo.to_dict("records")
                },
            }
        )
    return postos
