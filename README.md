# Abastece Baixada

Mapa dos postos de combustível mais baratos de Santos, São Vicente, Guarujá e Cubatão, com dados
públicos da ANP.

> Em construção. Fases 1 a 5 concluídas (dados, localização, mapa, filtros e design). Falta a publicação.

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

## Localização

A ANP não informa coordenadas. O endereço de cada posto é geocodificado pelo
[Nominatim](https://nominatim.org/) (© colaboradores do OpenStreetMap, ODbL), respeitando o limite
de 1 consulta por segundo. Os resultados ficam em `data/geocache.json`, então só postos novos geram
consultas.

Cada posto recebe `local.precisao`:

- `endereco`: o próprio posto ou o prédio foi encontrado;
- `rua`: centro da rua certa na cidade certa (pode ficar longe do número em avenidas longas);
- `bairro`: só o bairro foi encontrado;
- `manual`: coordenada definida à mão em `data/geo_manual.json`, no formato
  `{"CNPJ": {"lat": -23.96, "lon": -46.33}}`. Tem prioridade sobre o resto.

Postos sem localização ficam com `local: null` e aparecem no fim da execução.

Linhas com CNPJ, preço, data ou endereço inválidos são descartadas e contadas no campo
`descartes` de `public/data/postos.json`.

## Como rodar

### Site

Requer Node 20+.

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # testes da lógica de preços
npm run build     # gera dist/
```

O site lê `public/data/postos.json`, gerado pelo pipeline abaixo.

### Pipeline de dados

Requer Python 3.12+.

```bash
pip install -r requirements.txt
python -m pipeline.build            # gera public/data/postos.json
python -m pytest                    # testes
```

Opções: `--semanas N` (padrão 4) e `--saida caminho.json`.
