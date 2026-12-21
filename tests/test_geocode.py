import json

from pipeline.geocode import Geocodificador, expandir, geocodificar, palavras_chave


def posto(logradouro="AVENIDA ANA COSTA", numero="341", municipio="Santos", bairro="GONZAGA"):
    return {
        "cnpj": "11011703000131",
        "endereco": {
            "logradouro": logradouro,
            "numero": numero,
            "bairro": bairro,
            "municipio": municipio,
        },
    }


def resultado(road, cidade="Santos", lat=-23.96, lon=-46.33, tipo="secondary", categoria="highway"):
    return {
        "lat": str(lat),
        "lon": str(lon),
        "addresstype": tipo,
        "category": categoria,
        "display_name": f"{road}, {cidade}, São Paulo, Brasil",
        "address": {"road": road},
    }


class BuscaFalsa:
    def __init__(self, respostas):
        self.respostas = list(respostas)
        self.consultas = []

    def __call__(self, parametros):
        self.consultas.append(parametros)
        return self.respostas.pop(0) if self.respostas else []


def test_expande_abreviacoes_e_tira_acentos():
    assert expandir("AV. DR CLÁUDIO L DA COSTA") == "AVENIDA DOUTOR CLAUDIO L DA COSTA"
    assert palavras_chave("RUA PROF IDALINO PINEZ") == ["PROFESSOR", "IDALINO", "PINEZ"]


def test_aceita_rua_certa_na_cidade_certa():
    busca = BuscaFalsa([[resultado("Avenida Ana Costa")]])
    assert geocodificar(posto(), busca) == {"lat": -23.96, "lon": -46.33, "precisao": "rua"}


def test_marca_endereco_exato_quando_resultado_e_o_proprio_posto():
    busca = BuscaFalsa([[resultado("Avenida Ana Costa", tipo="amenity", categoria="amenity")]])
    assert geocodificar(posto(), busca)["precisao"] == "endereco"


def test_rejeita_rua_errada_cidade_errada_e_fora_da_regiao():
    busca = BuscaFalsa(
        [
            [
                resultado("Avenida Bernardo Geisel Filho"),
                resultado("Avenida Ana Costa", cidade="Salto"),
                resultado("Avenida Ana Costa", lat=-22.9, lon=-47.0),
            ],
        ]
    )
    assert geocodificar(posto(), busca) is None
    assert len(busca.consultas) == 4


def test_cai_para_bairro_quando_rua_nao_e_encontrada():
    busca = BuscaFalsa([[], [], [], [resultado("", tipo="suburb", categoria="place")]])
    local = geocodificar(posto(), busca)
    assert local["precisao"] == "bairro"
    assert busca.consultas[3] == {"q": "GONZAGA, Santos"}


def test_aceita_tipo_de_logradouro_diferente_e_grafia_parecida():
    busca = BuscaFalsa([[], [], [resultado("Avenida Benjamin Constant", cidade="São Vicente")]])
    local = geocodificar(posto("RUA BENJAMIM CONSTANT", municipio="São Vicente"), busca)
    assert local["precisao"] == "rua"
    assert busca.consultas[2] == {"q": "BENJAMIM CONSTANT, São Vicente"}


def test_aceita_rua_renomeada_quando_o_cep_bate():
    renomeada = resultado("Avenida Rei Pelé")
    renomeada["address"]["postcode"] = "11030-401"
    p = posto("AVENIDA ALMIRANTE SALDANHA DA GAMA")
    p["endereco"]["cep"] = "11030401"
    assert geocodificar(p, BuscaFalsa([[renomeada]]))["precisao"] == "rua"


def test_geocodificador_usa_manual_e_cache_antes_de_consultar(tmp_path):
    manual = tmp_path / "manual.json"
    manual.write_text(json.dumps({"99999999000199": {"lat": -23.9, "lon": -46.3}}))
    cache = tmp_path / "cache.json"
    busca = BuscaFalsa([[resultado("Avenida Ana Costa")]])
    geo = Geocodificador(cache, manual, busca)

    fixo = {**posto(), "cnpj": "99999999000199"}
    assert geo.localizar(fixo) == {"lat": -23.9, "lon": -46.3, "precisao": "manual"}
    assert geo.localizar(posto())["precisao"] == "rua"
    geo.salvar()

    novo = Geocodificador(cache, manual, BuscaFalsa([]))
    assert novo.localizar(posto())["precisao"] == "rua"
    assert len(busca.consultas) == 1


def test_falha_de_rede_nao_vai_para_o_cache(tmp_path):
    def quebra(_):
        raise OSError("sem rede")

    geo = Geocodificador(tmp_path / "c.json", tmp_path / "m.json", quebra)
    assert geo.localizar(posto()) is None
    assert geo.cache == {}


def test_expande_abreviacoes_de_titulos():
    assert expandir("RUA PROF.ARIST.DE MENEZES") == "RUA PROFESSOR ARISTOTELES DE MENEZES"
    assert expandir("AV CEL. JOAQUIM MONTENEGRO") == "AVENIDA CORONEL JOAQUIM MONTENEGRO"
