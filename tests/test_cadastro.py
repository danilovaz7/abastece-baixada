import pytest

from pipeline.cadastro import ler_cadastro, separar_endereco, unir

CABECALHO = (
    "CODIGOISIMP;AUTORIZACAO;DATAPUBLICACAO;RAZAOSOCIAL;CNPJ;ENDERECO;COMPLEMENTO;BAIRRO;"
    "CEP;UF;MUNICIPIO;BANDEIRA;DATAVINCULACAO"
)


def csv(*linhas: str) -> bytes:
    return ("\r\n".join([CABECALHO, *linhas]) + "\r\n").encode("utf-8")


def test_separa_logradouro_e_numero():
    assert separar_endereco("AVENIDA AFONSO PENA,  227") == ("AVENIDA AFONSO PENA", "227")
    assert separar_endereco("RODOVIA SP 55, KM 2, S/N") == ("RODOVIA SP 55, KM 2", "S/N")
    assert separar_endereco("RUA SEM NUMERO") == ("RUA SEM NUMERO", "")


def test_le_so_as_cidades_do_projeto_e_normaliza():
    conteudo = csv(
        "1;X;01/01/2020;POSTO A LTDA;1277960000166;AVENIDA AFONSO PENA,  227;;MACUCO;"
        "11020001;SP;SANTOS;VIBRA;01/01/2020",
        "2;X;01/01/2020;POSTO B LTDA;02414807000104;RUA X,  10;;CENTRO;11000000;SP;"
        "PRAIA GRANDE;IPIRANGA;01/01/2020",
        "3;X;01/01/2020;POSTO C LTDA;03542311000170;RUA Y,  5;;CENTRO;11310500;SP;"
        "SAO VICENTE;BANDEIRA BRANCA;01/01/2020",
        "4;X;01/01/2020;POSTO D LTDA;04550260000191;RUA Z,  1;;CENTRO;88000000;SC;"
        "SANTOS;VIBRA;01/01/2020",
    )
    postos = ler_cadastro(conteudo)
    assert [p["cnpj"] for p in postos] == ["01277960000166", "03542311000170"]
    assert postos[0]["endereco"]["logradouro"] == "AVENIDA AFONSO PENA"
    assert postos[0]["endereco"]["numero"] == "227"
    assert postos[0]["endereco"]["municipio"] == "Santos"
    assert postos[0]["precos"] == {}
    assert postos[1]["bandeira"] == "BRANCA"
    assert postos[1]["endereco"]["municipio"] == "São Vicente"


def test_falha_quando_o_formato_muda():
    with pytest.raises(ValueError, match="Colunas ausentes"):
        ler_cadastro(b"CNPJ;NOME\r\n1;X\r\n")


def posto(cnpj, nome, bandeira="BRANCA", precos=None, municipio="Santos"):
    return {
        "cnpj": cnpj,
        "nome": nome,
        "bandeira": bandeira,
        "endereco": {"municipio": municipio},
        "precos": precos or {},
    }


def test_unir_prefere_a_pesquisa_mas_mantem_a_bandeira_do_cadastro():
    cadastro = [posto("1", "RAZAO UM", "VIBRA"), posto("2", "RAZAO DOIS", "IPIRANGA")]
    pesquisa = [
        posto("1", "POSTO UM", "BRANCA", {"etanol": 1}),
        posto("9", "SO NA PESQUISA", precos={"gnv": 1}),
    ]
    postos = {p["cnpj"]: p for p in unir(cadastro, pesquisa)}
    assert set(postos) == {"1", "2", "9"}
    assert postos["1"]["nome"] == "POSTO UM"
    assert postos["1"]["bandeira"] == "VIBRA"
    assert postos["1"]["precos"] == {"etanol": 1}
    assert postos["2"]["precos"] == {}
