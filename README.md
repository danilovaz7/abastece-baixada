# Abastece Baixada

Mapa dos postos de combustível mais baratos de Santos, São Vicente, Guarujá e Cubatão, com dados
públicos da ANP.

**Site:** https://abastece-baixada.vercel.app

![Mapa e lista dos postos mais baratos](docs/print.png)

## Dados

- **Fonte:** [Levantamento de Preços de Combustíveis (LPC) da ANP](https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/levantamento-de-precos-de-combustiveis-ultimas-semanas-pesquisadas),
  planilha semanal "Preços por posto revendedor".
- **Crédito:** Agência Nacional do Petróleo, Gás Natural e Biocombustíveis (ANP).
- **Lista de postos:** [cadastro de revendedores varejistas da ANP](https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos/dados-cadastrais-dos-revendedores-varejistas-de-combustiveis-automotivos)
  (dados abertos). Todos os postos autorizados aparecem no mapa; os que a pesquisa semanal não
  cobriu ficam em cinza, sem preço.
- **Combustíveis:** gasolina comum, gasolina aditivada, etanol, diesel S10 e GNV (quando a ANP
  pesquisar GNV na região).
- **Janela:** as últimas 4 semanas publicadas. Para cada posto e combustível fica a coleta mais
  recente, sempre com a data.
- **Limitação:** a ANP pesquisa uma amostra de postos, não todos. Em dezembro de 2026 eram cerca de
  44 postos nas quatro cidades.

## Preços informados por usuários

Para cobrir os postos fora da amostra da ANP, qualquer pessoa pode informar o preço que viu, sem
cadastro, no balão do posto no mapa.

- **Exibição:** o preço informado aparece com o selo amarelo "usuário" e vale por 7 dias. Quando é
  mais recente que a coleta da ANP, ele a substitui no ranking. O valor mostrado é a mediana dos
  envios das 24 horas anteriores ao mais recente, para um envio errado isolado não prevalecer.
- **Proteções:** campo isca contra robôs, preço dentro de ±35% da mediana da ANP para o
  combustível, só postos do cadastro, até 5 envios por pessoa por dia e corpo de no máximo 2 KB.
- **Privacidade:** o IP não é guardado, só um hash dele com uma chave secreta (`SALT_IP`). Tudo é
  apagado após 30 dias. Veja `public/privacidade.html`.
- **Armazenamento:** um arquivo JSON privado no Vercel Blob (`abastece-baixada-relatos`, plano
  gratuito), gravado com controle de concorrência por ETag. A API fica em `api/precos.ts`
  (`GET` público com cache de 2 minutos e `POST`); as regras ficam em `api/_lib/relatos.ts`.
- **Variáveis na Vercel:** `BLOB_READ_WRITE_TOKEN` (criada ao ligar o Blob ao projeto) e `SALT_IP`.

## Localização

A ANP não informa coordenadas. O endereço de cada posto é geocodificado pelo
[Nominatim](https://nominatim.org/) (© colaboradores do OpenStreetMap, ODbL), respeitando o limite
de 1 consulta por segundo. Os resultados ficam em `data/geocache.json`, então só postos novos geram
consultas.

Depois, cada posto é encaixado no ponto exato do posto mapeado no OpenStreetMap
(`amenity=fuel`), quando há um que bata: mesma rua (com o número, se houver), ou a mesma bandeira a
menos de 400 m. Cada posto do OSM vai para no máximo um posto da ANP. A lista de postos do OSM vem
do Nominatim e fica em cache por 30 dias em `data/osm_postos.json`. Os postos do OSM que não casam
com nenhum posto da ANP ficam em `data/osm_sem_par.json` para revisão: podem estar fechados ou ter
outro CNPJ, por isso não entram no mapa. O OSM tem menos postos que o cadastro da ANP, então ele só
corrige posições; a lista de postos continua sendo a da ANP.

Postos que caem exatamente no mesmo ponto (centro da mesma rua) aparecem em círculo ao redor dele,
para um marcador não esconder o outro.

Cada posto recebe `local.precisao`:

- `posto`: ponto do posto mapeado no OpenStreetMap;
- `endereco`: o próprio posto ou o prédio foi encontrado;
- `rua`: centro da rua certa na cidade certa (pode ficar longe do número em avenidas longas);
- `bairro`: só o bairro foi encontrado;
- `manual`: coordenada definida à mão em `data/geo_manual.json`, no formato
  `{"CNPJ": {"lat": -23.96, "lon": -46.33}}`. Tem prioridade sobre o resto.

Postos sem localização ficam com `local: null` e aparecem no fim da execução.

Correções vindas do público chegam pelo link "Local errado ou posto fechado?" do balão e "Falta um
posto?" do rodapé, que abrem o formulário `.github/ISSUE_TEMPLATE/posto.yml` no GitHub. A correção
se aplica em `data/geo_manual.json`.

Linhas com CNPJ, preço, data ou endereço inválidos são descartadas e contadas no campo
`descartes` de `public/data/postos.json`.

## Atualização e publicação

- **Preços:** a GitHub Action `Atualizar preços` roda sábado e segunda às 9h (horário de Brasília) e pode ser disparada à mão em *Actions → Atualizar preços → Run workflow*. Ela roda os testes, gera o `postos.json`, aborta se vierem menos de 20 postos e faz commit no `main` só quando algo mudou.
- **Site:** a Vercel (plano gratuito) publica cada push no `main`. Assim, um commit de preços novos já vai ao ar.
- **CI:** cada PR roda ruff e pytest no pipeline e testes e build no site.

## Decisões

- Fonte semanal por posto da ANP em vez da série mensal de dados abertos, que chega com meses de atraso.
- Site estático com os dados da ANP num JSON gerado pelo pipeline. A única parte com servidor é a função dos preços informados por usuários.
- Geocodificação com cache versionado no repositório, para não repetir consultas ao Nominatim.
- Cores das etiquetas por terço de preço entre os postos visíveis, não por valor fixo, porque cada combustível tem uma faixa diferente.

## Como rodar

### Site

Requer Node 20+.

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # testes da lógica de preços
npm run build     # gera dist/
```

O site lê `public/data/postos.json`, gerado pelo pipeline abaixo. No `npm run dev` não há a API de
preços informados; o site funciona só com os dados da ANP. Para testar a API localmente, use
`vercel dev` com as variáveis do projeto.

### Pipeline de dados

Requer Python 3.12+.

```bash
pip install -r requirements.txt
python -m pipeline.build            # gera public/data/postos.json
python -m pytest                    # testes
```

Opções: `--semanas N` (padrão 4) e `--saida caminho.json`.
