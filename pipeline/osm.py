"""Postos de combustível do OpenStreetMap, para pôr cada posto da ANP no ponto exato.

O cadastro da ANP não tem coordenadas e a geocodificação por endereço quase sempre cai no
centro da rua. O OSM tem o ponto de cada posto mapeado (amenity=fuel), mas não tem todos:
por isso ele só corrige a posição dos postos da ANP; não acrescenta postos.

Os postos do OSM vêm do Nominatim (busca por "fuel" em quadrados que cobrem a região),
respeitando 1 requisição por segundo, e ficam em cache por 30 dias.
"""

from __future__ import annotations

import json
import math
import re
import time
import urllib.parse
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from pipeline.geocode import (
    INTERVALO_S,
    LAT_MAX,
    LAT_MIN,
    LON_MAX,
    LON_MIN,
    NOMINATIM,
    _parecidas,
    expandir,
    palavras_chave,
    sem_acento,
)

VALIDADE_CACHE = timedelta(days=30)
LIMITE_POR_BUSCA = 50
# Distância máxima para casar só por proximidade e bandeira, sem a rua bater.
RAIO_PROXIMIDADE_KM = 0.4
# Distância máxima quando a rua bate (a estimativa pode ser o centro de uma avenida longa).
RAIO_RUA_KM = 3.0
# Distância máxima quando a rua bate mas a bandeira do OSM é outra.
RAIO_TROCA_BANDEIRA_KM = 1.0

MARCAS_WIKIDATA = {
    "Q4836468": "VIBRA",  # Vibra Energia / Petrobras
    "Q110716465": "RAIZEN",  # Shell
    "Q154950": "RAIZEN",  # Shell plc
    "Q2081136": "IPIRANGA",
}

BuscarCaixa = Callable[[tuple[float, float, float, float]], list[dict]]


def marca_osm(nome: str, marca: str, operador: str, wikidata: str) -> str | None:
    if wikidata in MARCAS_WIKIDATA:
        return MARCAS_WIKIDATA[wikidata]
    texto = sem_acento(f" {marca} {nome} {operador} ")
    if "PETROBRAS" in texto or re.search(r"\bBR\b", texto):
        return "VIBRA"
    if "SHELL" in texto or "RAIZEN" in texto:
        return "RAIZEN"
    if "IPIRANGA" in texto:
        return "IPIRANGA"
    if re.search(r"\bALE\b", texto):
        return "ALE"
    return None


def simplificar(resultado: dict) -> dict:
    """Guarda só o que interessa de um resultado do Nominatim."""
    endereco = resultado.get("address", {})
    nomes = resultado.get("namedetails") or {}
    extras = resultado.get("extratags") or {}
    nome = nomes.get("name") or resultado.get("name") or ""
    return {
        "id": f"{resultado['osm_type']}/{resultado['osm_id']}",
        "lat": round(float(resultado["lat"]), 6),
        "lon": round(float(resultado["lon"]), 6),
        "nome": nome,
        "marca": marca_osm(
            nome,
            nomes.get("brand") or extras.get("brand", ""),
            extras.get("operator", ""),
            extras.get("brand:wikidata", ""),
        ),
        "rua": endereco.get("road", ""),
        "numero": endereco.get("house_number", ""),
        "cep": re.sub(r"\D", "", endereco.get("postcode", "")),
        "cidade": endereco.get("city") or endereco.get("town") or endereco.get("municipality", ""),
    }


def buscar_postos(buscar: BuscarCaixa, caixa=(LAT_MIN, LAT_MAX, LON_MIN, LON_MAX), partes=6):
    """Percorre a região em quadrados; divide de novo os que vierem cheios."""
    lat0, lat1, lon0, lon1 = caixa
    achados: dict[str, dict] = {}
    for i in range(partes):
        for j in range(partes):
            sub = (
                lat0 + (lat1 - lat0) * i / partes,
                lat0 + (lat1 - lat0) * (i + 1) / partes,
                lon0 + (lon1 - lon0) * j / partes,
                lon0 + (lon1 - lon0) * (j + 1) / partes,
            )
            resultados = buscar(sub)
            if len(resultados) >= LIMITE_POR_BUSCA:
                achados.update({p["id"]: p for p in buscar_postos(buscar, sub, 2)})
                continue
            for r in resultados:
                if r.get("category") == "amenity" and r.get("type") == "fuel":
                    p = simplificar(r)
                    achados[p["id"]] = p
    return sorted(achados.values(), key=lambda p: p["id"])


def buscador_caixas(user_agent: str) -> BuscarCaixa:
    ultimo = [0.0]

    def buscar(caixa: tuple[float, float, float, float]) -> list[dict]:
        espera = INTERVALO_S - (time.monotonic() - ultimo[0])
        if espera > 0:
            time.sleep(espera)
        lat0, lat1, lon0, lon1 = caixa
        consulta = {
            "q": "fuel",
            "format": "jsonv2",
            "limit": LIMITE_POR_BUSCA,
            "viewbox": f"{lon0},{lat1},{lon1},{lat0}",
            "bounded": 1,
            "addressdetails": 1,
            "extratags": 1,
            "namedetails": 1,
        }
        req = urllib.request.Request(
            f"{NOMINATIM}?{urllib.parse.urlencode(consulta)}",
            headers={"User-Agent": user_agent},
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.load(resp)
        finally:
            ultimo[0] = time.monotonic()

    return buscar


def carregar(cache: Path, buscar: BuscarCaixa, agora: datetime | None = None) -> list[dict]:
    """Usa o cache se tiver menos de 30 dias; senão busca de novo e grava."""
    agora = agora or datetime.now(UTC)
    if cache.exists():
        dados = json.loads(cache.read_text("utf-8"))
        if agora - datetime.fromisoformat(dados["baixadoEm"]) < VALIDADE_CACHE:
            return dados["postos"]
    postos = buscar_postos(buscar)
    if len(postos) < 30:
        raise RuntimeError(f"Só {len(postos)} postos no OpenStreetMap: busca incompleta?")
    cache.parent.mkdir(parents=True, exist_ok=True)
    texto = json.dumps(
        {"baixadoEm": agora.isoformat(timespec="seconds"), "postos": postos},
        ensure_ascii=False,
        indent=1,
    )
    cache.write_text(texto + "\n", encoding="utf-8")
    return postos


def distancia_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    dy = (lat2 - lat1) * 111.32
    dx = (lon2 - lon1) * 111.32 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(dx, dy)


def _rua_bate(posto: dict, estacao: dict) -> bool:
    chaves = palavras_chave(posto["endereco"]["logradouro"])
    if not chaves or not estacao["rua"]:
        return False
    rua = expandir(estacao["rua"]).split()
    acertos = sum(1 for p in chaves if any(_parecidas(p, r) for r in rua))
    return acertos >= min(2, len(chaves))


def _numero(texto: str) -> str:
    return re.sub(r"\D", "", texto or "")


def _pontuar(posto: dict, estacao: dict) -> float | None:
    """Quanto o posto da ANP parece ser este posto do OSM; None se não pode ser."""
    if sem_acento(estacao["cidade"]) != sem_acento(posto["endereco"]["municipio"]):
        return None
    local = posto.get("local")
    dist = (
        distancia_km(local["lat"], local["lon"], estacao["lat"], estacao["lon"]) if local else None
    )
    rua = _rua_bate(posto, estacao)
    numero = _numero(posto["endereco"]["numero"])
    mesmo_numero = bool(numero) and numero == _numero(estacao["numero"])
    marca_anp = posto["bandeira"] if posto["bandeira"] != "BRANCA" else None
    mesma_marca = marca_anp is not None and marca_anp == estacao["marca"]
    marcas_diferentes = (
        estacao["marca"] is not None and marca_anp is not None and marca_anp != estacao["marca"]
    )

    if rua and mesmo_numero:
        pass  # o endereço bate inteiro: vale mesmo com bandeira diferente (posto trocou)
    elif rua:
        # Bandeira diferente na mesma rua: o OSM pode estar desatualizado (o posto trocou de
        # bandeira). Aceita só perto e com nota menor, para um posto da mesma bandeira ganhar.
        limite = RAIO_TROCA_BANDEIRA_KM if marcas_diferentes else RAIO_RUA_KM
        if dist is not None and dist > limite or (marcas_diferentes and dist is None):
            return None
    elif mesma_marca and dist is not None and dist <= RAIO_PROXIMIDADE_KM:
        pass
    else:
        return None
    nota = 3 * mesmo_numero + 2 * rua + 1.5 * mesma_marca - 2 * marcas_diferentes
    return nota - (dist if dist is not None else 1.5)


def casar(postos: list[dict], estacoes: list[dict]) -> tuple[dict[str, dict], list[dict]]:
    """Casa cada posto da ANP com no máximo um posto do OSM, pelos pares de maior pontuação.

    Devolve {cnpj: posto do OSM} e a lista de postos do OSM que ficaram sem par.
    """
    pares = []
    for posto in postos:
        for estacao in estacoes:
            nota = _pontuar(posto, estacao)
            if nota is not None:
                pares.append((nota, posto["cnpj"], estacao["id"]))
    pares.sort(key=lambda p: (-p[0], p[1], p[2]))
    por_id = {e["id"]: e for e in estacoes}
    casados: dict[str, dict] = {}
    usados: set[str] = set()
    for _, cnpj, id_osm in pares:
        if cnpj in casados or id_osm in usados:
            continue
        casados[cnpj] = por_id[id_osm]
        usados.add(id_osm)
    return casados, [e for e in estacoes if e["id"] not in usados]


def aplicar(postos: list[dict], estacoes: list[dict]) -> list[dict]:
    """Move para o ponto do OSM os postos casados (salvo correção manual). Devolve os sem par."""
    casados, sobras = casar(postos, estacoes)
    for posto in postos:
        estacao = casados.get(posto["cnpj"])
        if estacao and (posto.get("local") or {}).get("precisao") != "manual":
            posto["local"] = {"lat": estacao["lat"], "lon": estacao["lon"], "precisao": "posto"}
    return sobras
