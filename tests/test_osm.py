import json
from datetime import UTC, datetime

from pipeline.osm import aplicar, buscar_postos, carregar, casar, marca_osm, simplificar


def posto(
    cnpj, logradouro, numero="10", bandeira="VIBRA", lat=-23.979, lon=-46.300, precisao="rua"
):
    return {
        "cnpj": cnpj,
        "bandeira": bandeira,
        "endereco": {"logradouro": logradouro, "numero": numero, "municipio": "Santos"},
        "local": {"lat": lat, "lon": lon, "precisao": precisao} if lat else None,
    }


def estacao(id_, rua, lat, lon, marca="VIBRA", numero="", cidade="Santos"):
    return {
        "id": id_,
        "lat": lat,
        "lon": lon,
        "nome": "",
        "marca": marca,
        "rua": rua,
        "numero": numero,
        "cep": "",
        "cidade": cidade,
    }


def test_reconhece_marcas():
    assert marca_osm("Posto BR - Tamburello", "", "", "") == "VIBRA"
    assert marca_osm("Petrobras", "", "", "") == "VIBRA"
    assert marca_osm("", "", "", "Q110716465") == "RAIZEN"
    assert marca_osm("Auto Posto Ipiranga Gaivota", "", "", "") == "IPIRANGA"
    assert marca_osm("Posto Brasil", "", "", "") is None


def test_casa_pela_proximidade_e_bandeira_quando_a_rua_do_osm_e_outra():
    # Caso real: ANP diz "PROF.ARIST.DE MENEZES"; o OSM põe o posto na rua de trás.
    anp = [posto("1", "RUA PROF.ARIST.DE MENEZES", lat=-23.9790, lon=-46.3001)]
    osm = [estacao("n/1", "Rua Enguaguaçú", -23.97938, -46.30039)]
    casados, sobras = casar(anp, osm)
    assert casados["1"]["id"] == "n/1"
    assert sobras == []


def test_nao_casa_por_proximidade_com_bandeira_diferente():
    anp = [posto("1", "RUA A", lat=-23.9790, lon=-46.3001)]
    osm = [estacao("n/1", "Rua B", -23.9792, -46.3002, marca="IPIRANGA")]
    assert casar(anp, osm)[0] == {}


def test_casa_pela_rua_mesmo_longe_do_centro_da_rua():
    anp = [posto("1", "AVENIDA ANA COSTA", bandeira="BRANCA", lat=-23.950, lon=-46.330)]
    osm = [estacao("n/1", "Avenida Ana Costa", -23.965, -46.333, marca=None)]
    assert casar(anp, osm)[0]["1"]["id"] == "n/1"


def test_cada_posto_do_osm_vai_para_um_so_posto_da_anp():
    anp = [
        posto("1", "AVENIDA ANA COSTA", numero="100", lat=-23.96, lon=-46.33),
        posto("2", "AVENIDA ANA COSTA", numero="900", lat=-23.96, lon=-46.33),
    ]
    osm = [
        estacao("n/1", "Avenida Ana Costa", -23.961, -46.331, numero="900"),
        estacao("n/2", "Avenida Ana Costa", -23.955, -46.329),
    ]
    casados, sobras = casar(anp, osm)
    assert casados["2"]["id"] == "n/1"
    assert casados["1"]["id"] == "n/2"
    assert sobras == []


def test_nao_casa_com_posto_de_outra_cidade():
    anp = [posto("1", "AVENIDA ANA COSTA")]
    osm = [estacao("n/1", "Avenida Ana Costa", -23.979, -46.300, cidade="São Vicente")]
    assert casar(anp, osm)[0] == {}


def test_aplicar_move_para_o_ponto_exato_mas_respeita_correcao_manual():
    anp = [
        posto("1", "AVENIDA ANA COSTA"),
        posto("2", "RUA XV", lat=-23.99, lon=-46.31, precisao="manual"),
    ]
    osm = [
        estacao("n/1", "Avenida Ana Costa", -23.97, -46.31),
        estacao("n/2", "Rua XV", -23.98, -46.31),
    ]
    aplicar(anp, osm)
    assert anp[0]["local"] == {"lat": -23.97, "lon": -46.31, "precisao": "posto"}
    assert anp[1]["local"]["precisao"] == "manual"


def test_simplifica_resultado_do_nominatim():
    r = {
        "osm_type": "node",
        "osm_id": 2061349109,
        "lat": "-23.9793760",
        "lon": "-46.3003942",
        "name": "Petrobras",
        "category": "amenity",
        "type": "fuel",
        "namedetails": {"name": "Petrobras", "brand": "BR"},
        "extratags": {"brand:wikidata": "Q4836468"},
        "address": {"road": "Rua Enguaguaçú", "city": "Santos", "postcode": "11030-270"},
    }
    assert simplificar(r) == {
        "id": "node/2061349109",
        "lat": -23.979376,
        "lon": -46.300394,
        "nome": "Petrobras",
        "marca": "VIBRA",
        "rua": "Rua Enguaguaçú",
        "numero": "",
        "cep": "11030270",
        "cidade": "Santos",
    }


def test_divide_quadrado_cheio_e_usa_cache(tmp_path):
    chamadas = []

    def buscar(caixa):
        chamadas.append(caixa)
        if len(chamadas) == 1:
            return [{}] * 50  # cheio: deve dividir
        return [
            {
                "osm_type": "node",
                "osm_id": len(chamadas),
                "lat": "-23.9",
                "lon": "-46.3",
                "category": "amenity",
                "type": "fuel",
                "address": {"city": "Santos"},
            }
        ]

    postos = buscar_postos(buscar, partes=6)
    assert len(chamadas) == 36 + 4 - 1 + 1  # 35 quadrados normais + 4 do quadrado dividido
    assert len(postos) == 39

    cache = tmp_path / "osm.json"
    agora = datetime(2026, 12, 21, tzinfo=UTC)
    cache.write_text(json.dumps({"baixadoEm": agora.isoformat(), "postos": postos[:1]}))
    assert carregar(cache, buscar, agora) == postos[:1]


def test_bandeira_diferente_na_mesma_rua_so_se_nao_houver_outra():
    anp = [posto("1", "AVENIDA SANTOS DUMONT", bandeira="IPIRANGA", lat=-23.97, lon=-46.25)]
    shell = estacao("n/1", "Avenida Santos Dumont", -23.971, -46.25, marca="RAIZEN")
    ipiranga = estacao("n/2", "Avenida Santos Dumont", -23.975, -46.25, marca="IPIRANGA")
    assert casar(anp, [shell, ipiranga])[0]["1"]["id"] == "n/2"
    assert casar(anp, [shell])[0]["1"]["id"] == "n/1"
    longe = estacao("n/3", "Avenida Santos Dumont", -23.99, -46.25, marca="RAIZEN")
    assert casar(anp, [longe])[0] == {}
