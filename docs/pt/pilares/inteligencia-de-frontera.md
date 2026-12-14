---
title: Pilar 4 — Inteligência de Fronteira
description: A camada de decisão do setor privado — hub de inteligência, terminal de mercados, workbench de exploração com console SQL no navegador, sala de situação, alertas e embeds, lentes de economia pós-AGI e soberania de computação, com ferramentas de BI encadeadas piloto → financiamento → decisão, tornadas bancáveis pela procedência determinística.
---

# Pilar 4 — Inteligência de Fronteira

**A tese.** Dar ao setor privado a inteligência para acelerar a fronteira na América Latina: terminal de mercados e indicadores comparáveis, exploração e análise de BI com procedência determinística, lentes de economia pós-AGI e soberania de computação, **a camada de decisão que converte dados verificados em investimento e implantação de tecnologia de fronteira**.

É o quarto pilar do [ciclo](/pt/pilares/): consome os resultados do [modelo soberano](/pt/pilares/modelo-soberano) (2 → 4), e as empresas que lucram com essa inteligência pagam ao [fundo fiduciário](/pt/pilares/fideicomiso-de-datos) com dados e tarifas (4 → 1).

::: info No enquadramento do grant
Na proposta de três pilares que o Futuros apresenta a financiadores, estas superfícies aparecem como saídas do **Motor de Governança** (P3), a camada que converte o corpus governado em decisões. O cânone da plataforma continua sendo o ciclo de quatro pilares: o mapeamento entre os dois enquadramentos está no [ciclo dos quatro pilares](/pt/pilares/).
:::

A camada subnacional somou em 2026-10-15 séries ADM1 e país de comportamento (Anatel, Pix, SII Chile, Conab, CNJ Justiça em Números, ENOE TIL1, ICFES Saber 11, IMSS, PNCP, MapBiomas, INPE PRODES, OSM amenities, SECOP II, SESNSP delitos, SIAP agrícola, TSE comparecimento, IBGE PNAD Contínua) com citações ao registro concreto e sem imputação; ver o [pipeline de dados](/pt/plataforma/pipeline-de-datos).

A camada de séries nacionais soma em 2026-10-15 evidência de comportamento (CEPALSTAT uso do tempo, UNESCO LLECE ERCE, GBIF ocorrências, GFW perda de cobertura arbórea, GitHub Innovation Graph ampliado; o lote 07: Glottolog, UN Comtrade HS, Digital Policy Alert, EIA IES, Ember emissões elétricas, EM-DAT HDX e GEM APS; o lote 08: HRMI ESR, UIT DataHub v3, Índice Lista Vermelha UICN, LAPOP, Latinobarómetro e Media Cloud Wayback; o lote 09: ReliefWeb HDX, UCDP por tipo de violência, WDPA via WDI, OpenAlex facetas OA/ODS e Overture Places; e o lote 10: OCDE PISA, PSMSL nível do mar, FMI IFS via DBnomics e OMPI IP Statistics) com citações ao registro concreto e sem imputação; ver [pipeline de dados](/plataforma/pipeline-de-datos).

## O corpus de tecnologias de fronteira

O arquivo `public/data/frontier-indicators/` deixa de servir oito colunas fabricadas (`provenance: "synthesised"`) e publica **97 indicadores citados em dez domínios** (IA/computação, semicondutores, nuclear, biotech, quantum, espaço, patentes, pesquisa/talento, energia/datacenter, indústria) para os 25 países. Cada valor sai do parameter-cache com seu `citation_id`; um zero que a fonte reporta se etiqueta `sourced-zero`; um país sem fonte leva `no-source` e `value: null`, nunca um zero inventado. O gate `check-frontier-provenance` impõe isso no prebuild.

Cobertura típica do bake: da ordem de 1.200 linhas com valor não nulo, ~580 zeros citados e ~630 sem fonte. Spots vivos (outubro de 2026): Brasil 1.884 MWe nucleares (IAEA CNPP), México 1.552 MWe, Chile um zero citado; Epoch AI conta 8 clusters no Brasil e 1 no México.

**Sete ausências medidas** (confirmadas por sonda, não preenchidas): computação de IA instalada em FLOPs por país; densidade robótica IFR nas 25 economias; capacidade de cabos submarinos em Tbps (o tier livre da TeleGeography não tem o campo); registros públicos de implantação de IA no Estado; VC deep-tech por país; slots orbitais ITU; adoção de IA em nível de firma. Também ficam de fora de propósito: Overpass/OSM datacenters (o host de ingestão recebe recusa :443; um fetch falho não é um zero), `cloud_regions` (as três fontes sondadas são `redistribute: false`) e a faixa de industry-deployment (nenhum indicador assável). Detalhe: `state/FRONTIER_CORPUS_SHIPPED.md`. O chat responde a partir de `frontier-ranking` / `frontier-country` / `frontier-gaps`; o cartão de pilar `PillarExtras` mostra quatro indicadores reais, não os fabricados.

### A superfície: /frontera {#la-superficie-frontera}

[/frontera](https://futuros.xyz/frontera?lang=pt) é a página do corpus: dez domínios, 25 países, cada cifra com o seu registo de fonte. Não reconstrói [/soberania-computo](https://futuros.xyz/soberania-computo?lang=pt) (capacidade de hospedar computação); liga a essa lente. O que mostra:

1. **Cobertura do corpus** (países, indicadores por país, valores citados, zeros obtidos, células sem fonte, fontes abertas).
2. **Ausências medidas** como conteúdo principal: cartões que contam quantos países responderam zero e quais de facto reportam um valor (por exemplo, zero data centers de IA de fronteira na região; três países com reatores de potência operáveis).
3. **Os dez domínios** (vista por domínio ou por país), com faixas por indicador e mapa de cobertura 25×10.
4. **Veredito do corpus anterior** (aposentado / substituído / mantido) e a lista de fontes com licença de republicação.

Os três estados leem-se de relance; um zero real nunca se confunde com uma célula vazia:

| Estado | No JSON | Na UI |
|---|---|---|
| Valor obtido | `status: "sourced"`, `value` ≠ 0, com `citation_id` | preenchimento sólido; o número abre a sua citação |
| Zero da fonte | `status: "sourced-zero"`, `value: 0`, com `citation_id` | lavagem plana; mostra `0` e a citação |
| Sem fonte | `status: "no-source"`, `value: null`, sem citação | trama tracejada; mostra `—`, nunca um zero inventado |

## Por que a procedência torna a inteligência bancável {#por-que-la-procedencia-hace-la-inteligencia-bancable}

O argumento central do pilar em uma linha: **um número citado é um número investível.** Um analista que leva um número a um comitê de investimento, ou um oficial de um banco de desenvolvimento que estrutura um instrumento, não pode defender um número de uma caixa-preta. Pode defender um número que remonta em dois cliques à sua fonte primária. A procedência determinística não é um recurso de compliance, é o que converte a inteligência em algo sobre o qual se pode agir com dinheiro real.

Por isso a mesma disciplina de fundamentação que serve a um regulador (pilar 3) serve a um investidor (pilar 4): ambos bebem do mesmo [modelo soberano](/pt/pilares/modelo-soberano) fundamentado no mesmo corpus verificado.

E o argumento não se pede às cegas: [/confianza](https://futuros.xyz/confianza?lang=pt) é o relatório público de confiança da plataforma: cobertura de procedência, frescor de cada fonte, carga de anomalias, lacunas de cobertura, fontes vencidas e registro de correções. A afirmação "um número citado é um número investível" é auditável nessa página.

## As superfícies ao vivo {#las-superficies-en-vivo}

### O hub: /inteligencia {#el-hub-inteligencia}

[/inteligencia](https://futuros.xyz/inteligencia?lang=pt): a porta de entrada para todo o pilar: um hub da suíte de BI (o análogo do Launchpad da Bloomberg) que agrupa cada superfície analítica pelo trabalho que ela faz, **explorar · filtrar e construir · monitorar · lentes analíticas · confiança e dados**. Torna o terminal completo legível e descobrível em vez de deixá-lo disperso em rotas soltas.

### Terminal de mercados {#terminal-de-mercados}

[/mercados](https://futuros.xyz/mercados?lang=pt): o screener de mercados: dezenas de indicadores comparáveis entre os 25 países, com ranking, ano de corte, índice base 100, exportação para CSV e listas de acompanhamento; integra projeções do IMF WEO. A vista por país [/mercados/:iso](https://futuros.xyz/mercados?lang=pt) aprofunda numa economia concreta. É o terminal a partir do qual um analista constrói uma tese com números rastreáveis.

A semântica exata das transformações (tudo do lado do cliente, em `src/routes/mercados.tsx`):

| Transformação | Semântica | Guardas de honestidade |
|---|---|---|
| Corte «as of» | cada célula toma o **último ponto da série com ano ≤ o ano escolhido**; se a série começa depois, a célula fica vazia («—»), nunca se interpola | abre por padrão em `min(ano atual − 1, último ano observado do WEO)` — o terminal **nunca abre sobre projeções** |
| Fronteira de projeção WEO | derivada dos próprios dados: horizonte = ano máximo de qualquer série WEO; primeiro ano projetado = horizonte − 5; último observado = horizonte − 6 | autocorrige-se ao reingerir um vintage novo (horizonte 2030 → observado 2024); toda célula WEO com ano ≥ primeiro projetado leva marca de projeção, mova-se o slider ou não |
| Rebase para 100 | base = valor da série no ano-base ou antes dele (2015 por padrão); cada ponto = `v / base × 100`, arredondado a uma casa decimal | país sem valor-base, ou com base = 0, é excluído da trajetória em vez de ser plotado errado |
| Ranking e calor | posição dentro da coorte no ano de corte, respeitando a direção boa do indicador (se «cair é melhor», menor valor = melhor rank); calor min–max por coluna | os filtros `≥ / ≤` vivem na URL (`f=id:op:val`), então cada tela filtrada é compartilhável e reproduzível tal e qual |

### Exploração de BI no navegador {#exploracion-bi-en-el-navegador}

[/explorar](https://futuros.xyz/explorar?lang=pt): o workbench de exploração autosserviço: o analista cruza as métricas que quiser contra os países que quiser sobre um dataset estático de **mais de 200 métricas × 25 países**, com vistas de tabela, tendência e dispersão; normalizações (valor bruto, índice base 100, z-score, variação interanual); presets regionais; realce cruzado entre vistas; vistas salvas com nome; estado compartilhável por URL; e exportação para CSV/SVG/PNG.

As quatro normalizações têm definição exata e determinística (`src/routes/explorar.tsx`), dois analistas com a mesma URL veem o mesmo número:

| Modo | Definição | Exclusões e guardas | Linha de referência |
|---|---|---|---|
| Bruto | o valor na sua unidade original | — | — |
| Índice base 100 | `v / base × 100` a uma casa decimal; base = último valor **no ano-base escolhido ou antes dele** | série sem base, ou com base = 0, é omitida do gráfico | y = 100 |
| Z-score | **por ano, entre os países em tela**: `(v − média) / σ` (σ populacional), a duas casas decimais | σ = 0 → divisor 1 (nunca infinito) | y = 0 |
| Interanual (YoY) | % de variação vs o ano **imediatamente anterior e consecutivo** — uma lacuna na série corta o cálculo, nunca se pula | sem ano prévio consecutivo, ou com valor prévio = 0 → ponto vazio | y = 0 | E para a análise avançada, uma quarta vista: um **console SQL sobre DuckDB-WASM**, carregado sob demanda ao abrir a aba, executado **inteiramente no navegador**, sem backend — as consultas não saem da máquina do analista. Análise séria, procedência intacta.

### Sala de Situação {#sala-de-situacion}

[/sala](https://futuros.xyz/sala?lang=pt): a sala de situação personalizada e citada para quem decide: agrega (nunca duplica) **o item mais importante de cada camada analítica**: instabilidade, maior movimento, anomalia principal, contradição entre fontes, previsão mais próxima, próxima eleição, atenção em ascensão, numa única tela ordenada por severidade, com link de volta para cada superfície completa. Montagem puramente do lado do cliente sobre JSON já gerado; zero backend, zero LLM até que o usuário escolha aprofundar no chat.

### Movimentos {#movimientos}

[/movimientos](https://futuros.xyz/movimientos?lang=pt): o detector de movimentos: quais indicadores se moveram, quanto e em qual direção, para captar mudanças significativas entre países e dimensões sem varrer tabelas à mão.

### Alertas e embeds {#alertas-y-embeds}

[/alertas](https://futuros.xyz/alertas?lang=pt): a lista de interesse para alertas: registra-se um e-mail (com país e tema opcionais) e chega uma confirmação; o **digest semanal por e-mail está em preparação**, e a própria página o diz. O que já opera hoje: um digest de anomalias em JSON em `GET /api/alerts-digest`, e um cron das segundas-feiras (`0 13 * * 1`) que o distribui aos webhooks configurados.

Os **embeds white-label** ([/embed/board](https://futuros.xyz/embed/board?lang=pt), `/embed/stat`, `/embed/chart`) permitem incrustar painéis, estatísticas e gráficos com marca e acento próprios em sites de terceiros (a inteligência do Futuros dentro do fluxo de trabalho do cliente, não numa aba à parte. A procedência viaja com o embed. E não é preciso montar a URL à mão: [/incrustar](https://futuros.xyz/incrustar?lang=pt) é o construtor autosserviço) escolhe-se parâmetro, país, indicador, tipo e tema, vê-se a pré-visualização ao vivo do iframe e copia-se o snippet de uma linha, sempre com o valor citado e seu chip de fonte.

### Lentes estratégicas {#lentes-estrategicas}

- [/economia-agi](https://futuros.xyz/economia-agi?lang=pt): a lente de economia pós-AGI: os complementos escassos num mundo de trabalho cognitivo abundante, com seis dimensões citadas, sliders de capital e posição líquida, e cenários. Ajuda um investidor a raciocinar sobre onde o valor se acumula quando a inteligência barateia.
- [/frontera](https://futuros.xyz/frontera?lang=pt): a fronteira tecnológica medida (dez domínios, zeros da fonte e ausências sem inventar). Detalhe acima em [A superfície: /frontera](#la-superficie-frontera).
- [/soberania-computo](https://futuros.xyz/soberania-computo?lang=pt): o índice de soberania de computação para 25 países (energia limpa, conectividade, financiamento e escala, com a restrição vinculante) e, no mesmo país, o custo de uma pilha soberana de IA para os 33 estados da CELAC. Três níveis de ambição — acesso, capacidade e pilha completa — mais um polo regional. O modelo subtrai GPU, cabos e IXP que já existem. Cada cifra de custo aponta para a fonte do estudo verificado de 15 out 2026. A mesma página compara a quota anual com o gasto público, a educação, a saúde e a P&D, o resultado fiscal, a rede elétrica, o aluguel publicado de uma H100 e o grupo EAR do país.
- [/dependencia](https://futuros.xyz/dependencia?lang=pt): a análise de dependência comercial e tecnológica (sobre dados do UN Comtrade): do que e de quem depende cada país, para ler risco geopolítico e de cadeia de suprimentos com posição não alinhada.
- [/horizonte-2035](https://futuros.xyz/horizonte-2035?lang=pt): o módulo de backcasting: estende a inclinação histórica de 10 anos do índice composto de cada país (mínimos quadrados) até 2035 e a compara com uma meta fixada pelo usuário. É explicitamente uma **extrapolação de tendência**, não uma previsão, a premissa é declarada na página e a série base é mostrada completa. O par natural da operação `forecast` do chat, aplicada à pergunta de fundo do pilar: estamos em trajetória para 2035?

### Mecanismos de fundo {#mecanismos-de-fondo}

Dois mecanismos sem rota própria que definem o que este terminal pode prometer:

- **Motor de previsão determinístico** (`server/chat/compute.ts`): as projeções da plataforma não são improvisadas por um LLM, são calculadas por código auditável via tendência OLS ou CAGR. Cada resultado sai marcado `projection: true` e citado aos extremos da sua janela de ajuste, e o motor se recusa a projetar com menos de 3 pontos históricos: prefere não responder a fabricar uma tendência. O detalhe operação por operação está em [a cadeia de decisão](#las-herramientas-de-bi-del-chat-la-cadena-de-decision), logo abaixo.
- **Feed institucional via MCP** (`server/mcp/handler.ts`): o corpus governado, exposto aos agentes de IA de terceiros (o copiloto interno de um banco de desenvolvimento ou de um ministério) mediante uma exposição fechada de 15 ferramentas somente leitura. É allowlist, não denylist: as ferramentas de web aberta ficam excluídas e qualquer ferramenta nova fora do corpus falha fechada por padrão. A instituição pergunta com suas próprias ferramentas e cada resposta chega com suas citações. Guia de conexão: [servidor MCP](/pt/dev/mcp).

## As ferramentas de BI do chat: a cadeia de decisão {#las-herramientas-de-bi-del-chat-la-cadena-de-decision}

O assistente ([modelo soberano](/pt/pilares/modelo-soberano)) expõe ferramentas de BI que encadeiam o dado até a decisão, cada resultado ligado à sua fonte:

- **`compute`**: cálculos determinísticos sobre as séries: `change`, `cagr`, `rank`, `gap_to_frontier`, `correlation`, `forecast`, `explain_change`. `forecast` projeta por tendência OLS (banda de 95% a partir dos resíduos dentro da amostra, exige ≥3 pontos históricos) ou por CAGR (exige extremos positivos); o resultado sai marcado `projection: true` e os extremos da janela de ajuste levam seu `citation_id`: a projeção herda a procedência. `explain_change` rankeia co-movimentos: o r de Pearson de cada indicador candidato do mesmo país contra a série do sujeito, e o declara explicitamente como **associação, não causalidade**.
- **`recommend_action`**: a cadeia **piloto → financiamento → tomador de decisão** (`server/chat/tools-action.ts`). Dado um país (ISO3) e um pilar, percorre o grafo do próprio corpus com **joins determinísticos, zero LLM na cadeia**:
  1. **Piloto**: filtra `pilots/_index.json` por país (primário ou alterno) e pilar (primário ou etiqueta); pontuação reproduzível = 0.6 pilar primário (0.3 etiqueta) + 0.1 país primário + maturidade como desempate (`scaling` > `mvp` > `concept`). Sem match → devolve `pilot: null` com a instrução explícita de declará-lo como lacuna, **não de inventar um**.
  2. **Financiamento**: as fontes do próprio piloto (com % de participação) mais seus instrumentos, unidos por slug contra `financing-instruments/_index.json`: emissor, faixa de ticket, elegibilidade e URL de aplicação.
  3. **Decisores**: `personas/_index.json` filtrado por país e afinidade ao pilar, descartando mandatos vencidos; pontuação = proximidade da decisão (camada 1 > 2 > 3) + titular com nome real acima de placeholder + estado da relação (warm-intro +1 … hostile −1) + readiness + bônus se o próprio cargo É o pilar (ministro da saúde para `salud`) + bônus executivo. Top 3, cada um com seu `tailored_ask` próprio; um ask vazio é devolvido `null` para que o chat redija um a partir do cargo, nunca um espaço em branco.
- **`get_discoveries`**: o radar proativo, com duas fontes: anomalias de `data-health.json` (saltos e quedas interanuais, magnitude = |z-score|) e contradições documentadas de `pulse/contradictions.json` (uma aberta pesa mais que uma resolvida). Ranking por magnitude, filtrável por pilar e país, cada achado com seu `citation_id`. É a ferramenta por trás de "o que eu deveria estar vigiando?".
- Além das ferramentas de recuperação (`search_corpus`, `get_dataset`, `resolve_metric`) que mantêm cada resposta fundamentada.

A cadeia completa, do indicador ao decisor:

```mermaid
flowchart TD
  A["Indicador citado do corpus gerado"] --> B["compute — forecast, explain_change"]
  A --> C["get_discoveries — anomalias e contradições"]
  B --> D["Diagnóstico: pilar fraco em um país"]
  C --> D
  D --> E["recommend_action — país ISO3 × pilar"]
  E --> F["Piloto mais bem ajustado<br/>(pontuação determinística)"]
  F --> G["Financiamento: fontes +<br/>instrumentos com ticket"]
  F --> H["Decisores: top 3 rankeados,<br/>cada um com seu ask"]
  G --> I["Cadeia bancável citada: o que<br/>fazer, quem paga, para quem ligar"]
  H --> I
```

Cada seta é um join sobre ativos governados do corpus; as citações viajam com o resultado (os números do piloto levam seus `citation_id`, e o capex/opex é declarado como estimativa de projeto salvo se o piloto estiver validado em campo).

::: tip Do número à decisão
O valor do pilar 4 não é mostrar dados bonitos, é fechar a distância entre um indicador verificado e uma decisão de investimento ou de implantação. A cadeia piloto → financiamento → decisão existe para que a inteligência não morra num painel, mas se converta num projeto bancável.
:::

## Painel para alocadores de capital {#panel-para-asignadores-de-capital}

[/asignadores](https://futuros.xyz/asignadores) é a superfície de consulta do pilar 4 para alocadores de capital em grande escala (e decisores de governança). Três peças, todas com fonte primária:

1. **Deltas de instrumentos regulatórios.** O que mudou em um instrumento nomeado (lei, circular, resolução CMN, Banxico, BCB, CNBV ou SFC) em relação à versão anterior, no nível da disposição e com permalink oficial para ambas as versões. O delta é extraído do registro de alterações da própria autoridade (por exemplo, o campo de atualizações do sistema de normas do BCB, ou a frase resolutiva de uma circular do Banxico reimpressa no DOF). Quando as duas versões não podem ser obtidas de forma verificável (um PDF digitalizado sem camada de texto, uma listagem gerada por JavaScript), o registro é publicado como "bloqueado" com sua razão explícita: um "sem delta verificável" honesto em vez de uma mudança inventada. A ficha mostra a mudança mais recente, mas a cadeia de alterações que ela conta ("N alterações registradas") é o registro completo da autoridade, nunca uma lista cortada: um limite silencioso transformaria um instrumento alterado 38 vezes em um alterado 8. E como nem todas essas alterações puderam ser parseadas no nível da disposição (muitas existem apenas no PDF oficial), a ficha informa em quantas há detalhe de disposições, para que o total não seja lido como se tudo estivesse parseado.
2. **Citações de bancos centrais e GEMs.** Os deltas carregam citações aos bancos centrais e reguladores emissores, e as publicações de estatísticas de inadimplência e recuperação do consórcio GEMs são citadas como contexto sem reproduzir números que não puderam ser extraídos do PDF oficial. O painel também lista os números de bancos centrais já citados no corpus da plataforma, com seus links profundos originais.
3. **Diretório por eixo de política.** Instituições e cargos públicos citados por país e eixo (regulação financeira, sistemas de pagamento, política monetária, finanças abertas). Um titular só é nomeado quando uma fonte primária oficial o comprova (por exemplo, o bloco de assinaturas da resolução ou circular no texto oficial); caso contrário, a entrada fica no nível da instituição. Não é um CRM: apenas papéis públicos, sem coleta de dados pessoais.

Os dados vivem em `public/data/allocator/` (instantâneos oficiais + bake determinístico validado por `scripts/allocator/citation-validator.ts`; o build falha se os deltas publicados deixarem de se reproduzir byte a byte a partir dos instantâneos comprometidos). O painel não é um terminal: sem cotações, sem livros de ofertas, sem dados de mercado em tempo real.

## Séries de alta frequência, ainda não publicadas

Em 30 de setembro de 2026 a plataforma registrou feeds que medem comportamento, não anuários institucionais: remessas e SPEI do Banxico, câmbio FIX, taxa objetivo, TIIE 28 e reservas; preços de mercado do PMA (HDX) por produto, sem um índice nacional inventado; demanda elétrica mensal da CAMMESA; mix mensal de geração da Ember (renováveis, fóssil, carvão, demanda e intensidade de CO₂) ao lado da geração total que já existia; e médias diárias de PM2.5 e PM10 do arquivo público da OpenAQ. Vivem na via HF (`ingest-hf.ts`). Não são servidos no terminal: a comporta de publicação segue admitindo só a NASA POWER, até que uma superfície os consuma. Mês ausente, estação com poucas horas ou célula Banxico N/E fica de fora. Nada é interpolado.

## O retorno ao ciclo {#el-retorno-al-ciclo}

As empresas que lucram com essa inteligência pagam ao [volante](/pt/pilares/) com dados e com tarifas (4 → 1): financiam a operação e aportam seus próprios conjuntos de dados ao [fundo fiduciário](/pt/pilares/fideicomiso-de-datos), recrutando a próxima coorte de contribuintes. A inteligência de fronteira não é o final da cadeia, é o que faz o ciclo pagar a si mesmo.

## Superfícies relacionadas {#superficies-relacionadas}

- [/inteligencia](https://futuros.xyz/inteligencia?lang=pt): o hub que organiza toda a suíte
- [/mercados](https://futuros.xyz/mercados?lang=pt) · [/explorar](https://futuros.xyz/explorar?lang=pt) · [/movimientos](https://futuros.xyz/movimientos?lang=pt) · [/sala](https://futuros.xyz/sala?lang=pt)
- [/alertas](https://futuros.xyz/alertas?lang=pt) · [/incrustar](https://futuros.xyz/incrustar?lang=pt) · [/embed/board](https://futuros.xyz/embed/board?lang=pt) · [/confianza](https://futuros.xyz/confianza?lang=pt)
- [/economia-agi](https://futuros.xyz/economia-agi?lang=pt) · [/frontera](https://futuros.xyz/frontera?lang=pt) · [/soberania-computo](https://futuros.xyz/soberania-computo?lang=pt) · [/dependencia](https://futuros.xyz/dependencia?lang=pt) · [/horizonte-2035](https://futuros.xyz/horizonte-2035?lang=pt)
- [/incertidumbre](https://futuros.xyz/incertidumbre?lang=pt): os índices de democracia do V-Dem com seu intervalo crível como banda sombreada: incerteza de medição real, não um ponto que finge precisão. [/simulaciones](https://futuros.xyz/simulaciones?lang=pt): o simulador de intervenções de fronteira: cada problema regional persistente com seu piloto modelado, re-executável ajustando escopo, países, mix de capital e rota tecnológica.
- Referência técnica para integradores: [API pública v1](/pt/dev/public-api), [servidor MCP](/pt/dev/mcp), [embeds e white-label](/pt/dev/embeds).

Volte ao [ciclo dos quatro pilares](/pt/pilares/) para ver como este pilar recruta a próxima volta do volante.
