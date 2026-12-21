import io
from datetime import date

import pandas as pd
import pytest

from pipeline.anp import COLUNAS, ler_planilha, links_semanais, montar_postos, normalizar

CABECALHO = list(COLUNAS)


def linha(**campos):
    base = {
        "CNPJ": "11011703000131",
        "RAZÃO": "POSTO EXEMPLO LTDA",
        "FANTASIA": "POSTO EXEMPLO",
        "ENDEREÇO": "AVENIDA ANA COSTA",
        "NÚMERO": "100",
        "COMPLEMENTO": None,
        "BAIRRO": "GONZAGA",
        "CEP": "11060000",
        "MUNICÍPIO": "SANTOS",
        "ESTADO": "SAO PAULO",
        "BANDEIRA": "BRANCA",
        "PRODUTO": "GASOLINA COMUM",
        "UNIDADE DE MEDIDA": "R$ / litro",
        "PREÇO DE REVENDA": "6.49",
        "DATA DA COLETA": "2026-12-14 00:00:00",
    }
    base.update(campos)
    return base


def planilha(linhas):
    """Reproduz o layout da ANP: bloco de títulos, linha em branco e depois o cabeçalho."""
    titulos = [["AGÊNCIA NACIONAL DO PETRÓLEO"], ["PERÍODO: 13/12/2026 A 19/12/2026"], []]
    corpo = [[registro[c] for c in CABECALHO] for registro in linhas]
    buffer = io.BytesIO()
    pd.DataFrame(titulos + [CABECALHO] + corpo).to_excel(buffer, header=False, index=False)
    buffer.seek(0)
    return buffer


def test_ler_planilha_encontra_cabecalho_apos_titulos():
    df = ler_planilha(planilha([linha()]))
    assert list(df.columns) == list(COLUNAS.values())
    assert df.loc[0, "municipio"] == "SANTOS"


def test_ler_planilha_falha_sem_coluna_obrigatoria():
    buffer = io.BytesIO()
    pd.DataFrame([["CNPJ", "RAZÃO"], ["1", "X"]]).to_excel(buffer, header=False, index=False)
    buffer.seek(0)
    with pytest.raises(ValueError, match="Colunas ausentes"):
        ler_planilha(buffer)


def test_normalizar_filtra_cidades_estado_e_produtos():
    df = ler_planilha(
        planilha(
            [
                linha(),
                linha(**{"MUNICÍPIO": "PRAIA GRANDE"}),
                linha(**{"MUNICÍPIO": "SANTOS", "ESTADO": "SANTA CATARINA"}),
                linha(**{"PRODUTO": "GLP"}),
                linha(**{"PRODUTO": "DIESEL S500"}),
                linha(**{"MUNICÍPIO": "SAO VICENTE", "PRODUTO": "ETANOL"}),
            ]
        )
    )
    registros = normalizar(df).registros
    assert sorted(registros["municipio"]) == ["Santos", "São Vicente"]
    assert set(registros["produto"]) == {"gasolina_comum", "etanol"}


def test_normalizar_descarta_linhas_invalidas_e_conta_motivo():
    df = ler_planilha(
        planilha(
            [
                linha(),
                linha(**{"PREÇO DE REVENDA": "0"}),
                linha(**{"PREÇO DE REVENDA": "abc"}),
                linha(**{"CNPJ": "123"}),
                linha(**{"DATA DA COLETA": "sem data"}),
                linha(**{"ENDEREÇO": None}),
            ]
        )
    )
    resultado = normalizar(df)
    assert len(resultado.registros) == 1
    assert resultado.descartes == {
        "preço fora da faixa plausível": 1,
        "preço não numérico": 1,
        "CNPJ inválido": 1,
        "data inválida": 1,
        "sem endereço": 1,
    }


def test_normalizar_completa_cnpj_e_cep_com_zeros():
    df = ler_planilha(planilha([linha(CNPJ="198451000185", CEP="1060000")]))
    registro = normalizar(df).registros.iloc[0]
    assert registro["cnpj"] == "00198451000185"
    assert registro["cep"] == "01060000"
    assert registro["preco"] == 6.49
    assert registro["data"] == "2026-12-14"


def test_montar_postos_mantem_coleta_mais_recente_por_produto():
    df = ler_planilha(
        planilha(
            [
                linha(**{"PREÇO DE REVENDA": "6.99", "DATA DA COLETA": "2026-12-07"}),
                linha(**{"PREÇO DE REVENDA": "6.49", "DATA DA COLETA": "2026-12-14"}),
                linha(
                    **{
                        "PRODUTO": "ETANOL",
                        "PREÇO DE REVENDA": "4.29",
                        "DATA DA COLETA": "2026-12-01",
                    }
                ),
            ]
        )
    )
    postos = montar_postos(normalizar(df).registros)
    assert len(postos) == 1
    precos = postos[0]["precos"]
    assert precos["gasolina_comum"] == {
        "valor": 6.49,
        "unidade": "R$ / litro",
        "data": "2026-12-14",
    }
    assert precos["etanol"]["valor"] == 4.29
    assert postos[0]["nome"] == "POSTO EXEMPLO"


def test_links_semanais_respeita_ordem_quantidade_e_datas():
    base = "https://www.gov.br/anp/pt-br/x/arquivos-lpc/2026"
    html = (
        f'<a href="{base}/revendas_lpc_2026_12_13-2026_12_19.xlsx">a</a>'
        f'<a href="{base}/resumo_semanal_lpc_2026-12-13_2026-12-19.xlsx">r</a>'
        f'<a href="{base}/revendas_lpc_2026-12-06_2026-12-12.xlsx">b</a>'
        f'<a href="{base}/revendas_lpc_2026_12_13-2026_12_19.xlsx">dup</a>'
        f'<a href="{base}/revendas_lpc_2026_11_29-2026_12_05.xlsx">c</a>'
    )
    semanas = links_semanais(html, 2)
    assert [s.inicio for s in semanas] == [date(2026, 12, 13), date(2026, 12, 6)]
    assert semanas[1].fim == date(2026, 12, 12)
