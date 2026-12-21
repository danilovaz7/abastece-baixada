"""Moderação dos preços informados por usuários. Roda na Action "Moderar preços".

Lê as opções das variáveis de ambiente (ACAO, CNPJ, COMBUSTIVEL, BLOQUEAR) e fala com
/api/moderar usando o segredo MODERACAO_TOKEN. Escreve o resultado no resumo da execução.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request

NOMES = {
    "gasolina_comum": "Gasolina comum",
    "gasolina_aditivada": "Gasolina aditivada",
    "etanol": "Etanol",
    "diesel_s10": "Diesel S10",
    "gnv": "GNV",
}


def chamar(metodo: str, corpo: dict | None = None) -> dict:
    url = os.environ.get("SITE", "https://abastece-baixada.vercel.app") + "/api/moderar"
    dados = json.dumps(corpo).encode() if corpo is not None else None
    pedido = urllib.request.Request(url, data=dados, method=metodo)
    pedido.add_header("authorization", f"Bearer {os.environ['MODERACAO_TOKEN']}")
    pedido.add_header("content-type", "application/json")
    try:
        with urllib.request.urlopen(pedido, timeout=30) as resposta:
            return json.load(resposta)
    except urllib.error.HTTPError as erro:
        mensagem = erro.read().decode(errors="replace")
        sys.exit(f"::error::{erro.code} ao chamar {url}: {mensagem}")


def postos() -> dict[str, dict]:
    with open("public/data/postos.json", encoding="utf-8") as arquivo:
        return {p["cnpj"]: p for p in json.load(arquivo)["postos"]}


def preco(valor: float | None) -> str:
    return "–" if valor is None else f"R$ {valor:.2f}".replace(".", ",")


def listar() -> list[str]:
    linhas = chamar("GET")["linhas"]
    cadastro = postos()
    saida = ["## Preços informados por usuários (últimos 7 dias)", ""]
    if not linhas:
        return [*saida, "Nenhum preço informado no momento."]
    saida += [
        "| Posto | Cidade | CNPJ | Combustível | Preço | Envios | Contestações | No site? |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for linha in linhas:
        posto = cadastro.get(linha["cnpj"], {})
        cidade = posto.get("endereco", {}).get("municipio", "")
        no_site = "sim" if linha["visivel"] else "não"
        saida.append(
            f"| {posto.get('nome', '?')} | {cidade} | `{linha['cnpj']}` "
            f"| {NOMES.get(linha['combustivel'], linha['combustivel'])} | {preco(linha['valor'])} "
            f"| {linha['envios']} | {linha['contestacoes']} | {no_site} |"
        )
    return saida


def apagar() -> list[str]:
    cnpj = re.sub(r"\D", "", os.environ.get("CNPJ", ""))
    if len(cnpj) != 14:
        sys.exit("::error::Para apagar, informe o CNPJ do posto (14 dígitos). Rode 'listar' antes.")
    combustivel = os.environ.get("COMBUSTIVEL", "todos")
    bloquear = os.environ.get("BLOQUEAR", "false") == "true"
    resultado = chamar("POST", {"cnpj": cnpj, "combustivel": combustivel, "bloquear": bloquear})
    nome = postos().get(cnpj, {}).get("nome", cnpj)
    qual = "todos os combustíveis" if combustivel == "todos" else NOMES.get(combustivel)
    saida = [
        "## Apagar preços informados",
        "",
        f"Posto: **{nome}** (`{cnpj}`), {qual}.",
        f"Envios apagados: **{resultado['removidos']}**.",
    ]
    if bloquear:
        saida.append(f"Pessoas bloqueadas: **{resultado['bloqueados']}**.")
    saida.append("")
    saida.append("O site reflete a mudança em até 3 minutos.")
    return saida


def main() -> None:
    acao = os.environ.get("ACAO", "listar")
    saida = apagar() if acao == "apagar" else listar()
    texto = "\n".join(saida) + "\n"
    print(texto)
    resumo = os.environ.get("GITHUB_STEP_SUMMARY")
    if resumo:
        with open(resumo, "a", encoding="utf-8") as arquivo:
            arquivo.write(texto)


if __name__ == "__main__":
    main()
