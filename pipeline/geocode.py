"""Geocodificação dos postos pelo Nominatim (OpenStreetMap), com cache em disco.

Política de uso do Nominatim: no máximo 1 requisição por segundo, User-Agent identificável
e cache dos resultados. https://operations.osmfoundation.org/policies/nominatim/
"""

from __future__ import annotations

import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from collections.abc import Callable
from difflib import SequenceMatcher
from pathlib import Path

NOMINATIM = "https://nominatim.openstreetmap.org/search"
INTERVALO_S = 1.1

# Retângulo que cobre Santos, São Vicente, Guarujá e Cubatão.
LAT_MIN, LAT_MAX = -24.05, -23.75
LON_MIN, LON_MAX = -46.55, -46.05

ABREVIACOES = {
    "AV": "AVENIDA",
    "R": "RUA",
    "DR": "DOUTOR",
    "PROF": "PROFESSOR",
    "PRES": "PRESIDENTE",
    "CONS": "CONSELHEIRO",
    "GAL": "GENERAL",
    "GEN": "GENERAL",
    "ALM": "ALMIRANTE",
    "STA": "SANTA",
    "STO": "SANTO",
    "PCA": "PRACA",
    "PC": "PRACA",
    "ARIST": "ARISTOTELES",
    "CEL": "CORONEL",
    "ENG": "ENGENHEIRO",
    "CAP": "CAPITAO",
    "CMTE": "COMANDANTE",
    "MAL": "MARECHAL",
    "BRIG": "BRIGADEIRO",
    "DES": "DESEMBARGADOR",
    "SEN": "SENADOR",
    "DEP": "DEPUTADO",
    "VER": "VEREADOR",
    "PE": "PADRE",
    "ROD": "RODOVIA",
    "ESTR": "ESTRADA",
    "TV": "TRAVESSA",
    "AL": "ALAMEDA",
    "JD": "JARDIM",
    "VL": "VILA",
}
TIPOS_LOGRADOURO = {"RUA", "AVENIDA", "PRACA", "RODOVIA", "ESTRADA", "TRAVESSA", "ALAMEDA"}
TIPOS_EXATOS = {"amenity", "building", "house", "shop"}

Buscar = Callable[[dict], list[dict]]


def sem_acento(texto: str) -> str:
    return unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode().upper()


def expandir(logradouro: str) -> str:
    palavras = re.sub(r"[.,-]", " ", sem_acento(logradouro)).split()
    return " ".join(ABREVIACOES.get(p, p) for p in palavras)


def palavras_chave(logradouro: str) -> list[str]:
    return [p for p in expandir(logradouro).split() if len(p) > 2 and p not in TIPOS_LOGRADOURO]


def chave_cache(posto: dict) -> str:
    e = posto["endereco"]
    return sem_acento(f"{posto['cnpj']}|{e['logradouro']}|{e['numero']}|{e['municipio']}")


def no_retangulo(lat: float, lon: float) -> bool:
    return LAT_MIN <= lat <= LAT_MAX and LON_MIN <= lon <= LON_MAX


def _parecidas(a: str, b: str) -> bool:
    return a == b or (len(a) > 4 and SequenceMatcher(None, a, b).ratio() >= 0.85)


def _confere(resultado: dict, municipio: str, chaves: list[str] | None, cep: str = "") -> bool:
    lat, lon = float(resultado["lat"]), float(resultado["lon"])
    if not no_retangulo(lat, lon):
        return False
    if sem_acento(municipio) not in sem_acento(resultado.get("display_name", "")):
        return False
    if chaves is None:
        return True
    endereco = resultado.get("address", {})
    if cep and re.sub(r"\D", "", endereco.get("postcode", "")) == cep:
        return True
    rua = expandir(endereco.get("road", "")).split()
    acertos = sum(1 for p in chaves if any(_parecidas(p, r) for r in rua))
    return acertos >= min(2, len(chaves))


def geocodificar(posto: dict, buscar: Buscar) -> dict | None:
    """Tenta do mais preciso ao menos preciso; devolve lat, lon e precisão, ou None."""
    e = posto["endereco"]
    cidade = e["municipio"]
    logradouro = expandir(e["logradouro"])
    chaves = palavras_chave(e["logradouro"])
    tentativas = [
        ({"street": f"{e['numero']} {logradouro}", "city": cidade}, chaves),
        ({"q": f"{logradouro}, {cidade}"}, chaves),
        ({"q": f"{' '.join(chaves)}, {cidade}"}, chaves),
    ]
    if e["bairro"]:
        tentativas.append(({"q": f"{e['bairro']}, {cidade}"}, None))

    for parametros, exigir in tentativas:
        if exigir is not None and not exigir:
            continue
        for resultado in buscar(parametros):
            if _confere(resultado, cidade, exigir, e.get("cep", "")):
                if exigir is None:
                    precisao = "bairro"
                elif (
                    resultado.get("category") in TIPOS_EXATOS
                    or resultado.get("addresstype") in TIPOS_EXATOS
                ):
                    precisao = "endereco"
                else:
                    precisao = "rua"
                return {
                    "lat": round(float(resultado["lat"]), 6),
                    "lon": round(float(resultado["lon"]), 6),
                    "precisao": precisao,
                }
    return None


def buscador_nominatim(user_agent: str) -> Buscar:
    ultimo = [0.0]

    def buscar(parametros: dict) -> list[dict]:
        espera = INTERVALO_S - (time.monotonic() - ultimo[0])
        if espera > 0:
            time.sleep(espera)
        consulta = {
            **parametros,
            "state": "São Paulo",
            "country": "Brasil",
            "format": "jsonv2",
            "addressdetails": 1,
            "limit": 5,
            "countrycodes": "br",
        }
        if "q" in parametros:
            consulta.pop("state")
            consulta.pop("country")
            consulta["q"] = f"{parametros['q']}, SP, Brasil"
        url = f"{NOMINATIM}?{urllib.parse.urlencode(consulta)}"
        req = urllib.request.Request(url, headers={"User-Agent": user_agent})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.load(resp)
        finally:
            ultimo[0] = time.monotonic()

    return buscar


class Geocodificador:
    """Aplica correções manuais, depois o cache e só então consulta o Nominatim."""

    def __init__(self, cache: Path, manual: Path, buscar: Buscar):
        self.cache_path = cache
        self.cache: dict = json.loads(cache.read_text("utf-8")) if cache.exists() else {}
        self.manual: dict = json.loads(manual.read_text("utf-8")) if manual.exists() else {}
        self.buscar = buscar

    def localizar(self, posto: dict) -> dict | None:
        if posto["cnpj"] in self.manual:
            m = self.manual[posto["cnpj"]]
            return {"lat": m["lat"], "lon": m["lon"], "precisao": "manual"}
        chave = chave_cache(posto)
        if chave not in self.cache:
            try:
                self.cache[chave] = geocodificar(posto, self.buscar)
            except (OSError, ValueError) as erro:
                print(f"Falha ao geocodificar {posto['cnpj']}: {erro}", file=sys.stderr)
                return None
        return self.cache[chave]

    def salvar(self) -> None:
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        texto = json.dumps(self.cache, ensure_ascii=False, indent=1, sort_keys=True)
        self.cache_path.write_text(texto + "\n", encoding="utf-8")
