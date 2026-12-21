# Abastece Baixada

Mapa dos postos de combustível mais baratos de Santos, São Vicente, Guarujá e Cubatão, com dados
públicos da ANP.

> Em construção. Fase 1 (pipeline de dados) concluída; o mapa vem nas próximas fases.

## Dados

- **Fonte:** [Levantamento de Preços de Combustíveis (LPC) da ANP](https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/levantamento-de-precos-de-combustiveis-ultimas-semanas-pesquisadas),
  planilha semanal "Preços por posto revendedor".
- **Crédito:** Agência Nacional do Petróleo, Gás Natural e Biocombustíveis (ANP).
- **Combustíveis:** gasolina comum, gasolina aditivada, etanol, diesel S10 e GNV (quando a ANP
  pesquisar GNV na região).
- **Janela:** as últimas 4 semanas publicadas. Para cada posto e combustível fica a coleta mais
  recente, sempre com a data.
- **Limitação:** a ANP pesquisa uma amostra de postos, não todos. Em dezembro de 2026 eram cerca de
  44 postos nas quatro cidades.

Linhas com CNPJ, preço, data ou endereço inválidos são descartadas e contadas no campo
`descartes` de `public/data/postos.json`.

## Como rodar

Requer Python 3.12+.

```bash
pip install -r requirements.txt
python -m pipeline.build            # gera public/data/postos.json
python -m pytest                    # testes
```

Opções: `--semanas N` (padrão 4) e `--saida caminho.json`.
