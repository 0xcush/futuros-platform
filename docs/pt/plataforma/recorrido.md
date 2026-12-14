---
title: Tour pela plataforma
description: Índice de todas as superfícies do Futuros — atlas, assistente, governança, economia AGI, pulso, prioridades, pilotos, personas, clima, dados e confiança, alertas e embeds — com sua rota e o pilar estratégico que atende.
---

# Tour pela plataforma

Esta página é o índice completo do produto: cada superfície visível em [futuros.xyz](https://futuros.xyz/?lang=pt), o que ela faz e qual dos [quatro pilares estratégicos](../pilares/) atende. Os pilares são uma lente paralela sobre a plataforma, **1 Fundo Fiduciário de Dados · 2 Modelo Soberano · 3 Governança e Democracia · 4 Inteligência de Fronteira**: não a taxonomia setorial de 10 eixos que vive por baixo. Em materiais do grant, o pilar 3 leva o codinome **Motor de Governança** e absorve a camada de decisão do pilar 4: o mapeamento completo vive na [apresentação em três pilares](../pilares/#presentacion-en-tres-pilares-marco-del-grant).

Tudo o que segue roda sobre o mesmo substrato: JSON estático baked, ligado um a um à sua fonte primária, servido como SPA. A regra é constante em cada tela, [toda cifra remonta à sua fonte em dois cliques](./procedencia).

**A porta de entrada.** A raiz de [futuros.xyz](https://futuros.xyz/?lang=pt) serve uma landing estática (o postbuild renomeia `landing.html`→`index.html`; a SPA vive em `spa.html` via rewrite); dentro da SPA, `/` redireciona para `/atlas`, a superfície canônica de entrada. A tese dos quatro pilares tem sua própria página ao vivo: [/pilares](https://futuros.xyz/pilares?lang=pt).

**Em todas as páginas.** Algumas capacidades não são uma rota, e sim cromo global: o lançador de chat (o assistente está disponível a partir de qualquer página, não só de /sala), a paleta de comandos (⌘K), o modo PWA instalável com suporte offline e o parâmetro `?lang=` (ES/EN/PT), que se conserva em toda a navegação. A maioria das superfícies é puramente estática; **catorze funções serverless** sustentam as interativas, o assistente e o protocolo (`chat`, `chat-turns`, `mcp`), o fundo fiduciário de dados (`contribute`, `revoke`, `intake`), a deliberação (`consensus`, `questions`, `backlog`), os alertas (`alerts-subscribe`, `alerts-digest`), o cribado de políticas (`policy-screen`), o hop de outreach (`o`) e a auditoria de postura (`env-levers`). O detalhe vive nos docs de developers.

## Atlas e países {#atlas-y-paises}

O substrato de dados comparáveis: 25 países, 10 eixos setoriais, séries históricas que recuam até 2000.

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Atlas | [/atlas](https://futuros.xyz/atlas?lang=pt) · [/atlas/$iso](https://futuros.xyz/atlas?lang=pt) | Mapa-insígnia. A capa regional leva a um país; cada país tem sua própria rota (`/atlas/BRA`), com seu título, sua entrada de histórico e seu link compartilhável, e é ali que vivem os 10 eixos e seus indicadores citados. Os links antigos `?country=` redirecionam para a nova rota preservando o resto da consulta. | 4 · 3 |
| Explorar | [/explorar](https://futuros.xyz/explorar?lang=pt) | Bancada de exploração self-serve: 625 métricas × 25 países, vistas tabela/tendência/dispersão, transformações (índice=100, z, YoY), export CSV/SVG/PNG, URL compartilhável — com um console SQL (DuckDB-WASM) como aba sob demanda; seu motor é carregado em runtime do CDN da jsDelivr e degrada graciosamente sem conexão. | 4 |
| Mercados | [/mercados](https://futuros.xyz/mercados?lang=pt) · [/mercados/$iso](https://futuros.xyz/mercados?lang=pt) | Terminal de indicadores comparáveis tipo screener: ranking, ano de corte, índice=100, exportação CSV, watchlist; ficha por país com IMF WEO. | 4 |
| Comparar | [/comparar](https://futuros.xyz/comparar?lang=pt) | Comparação direta de países sobre qualquer indicador. | 4 |
| Correlações | [/correlaciones](https://futuros.xyz/correlaciones?lang=pt) | Relações entre indicadores, com a advertência explícita de que associação ≠ causalidade. | 4 |
| Similares | [/similares](https://futuros.xyz/similares?lang=pt) | Países mais parecidos por perfil de indicadores. | 4 |
| Índice (construtor) | [/indice](https://futuros.xyz/indice?lang=pt) | Construtor de índices compostos próprios: escolha componentes, pesos e normalização (min-max/z) sobre indicadores citados; os 25 países se reclassificam ao vivo, tudo client-side. | 4 |
| Índices (transparência) | [/indices](https://futuros.xyz/indices?lang=pt) | Hub de transparência dos compostos publicados (ICF, ISC, IAC, ICR): árvore de pesos e metodologia lidas dos próprios arquivos baked. O ICF (goalpost, `scores.json`) aparece em /comparar e na manchete do atlas. | 4 · 3 |

## Assistente e inteligência {#asistente-e-inteligencia}

O assistente de chat com ancoragem determinista e as salas de síntese. Detalhe completo em [O assistente](./asistente).

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Sala de Situação | [/sala](https://futuros.xyz/sala?lang=pt) | Sala de situação personalizada + chat citado e ancorado; top-1 por camada (instabilidade, movimento, anomalia, contradição, previsão, eleição, atenção). | 2 · 3 |
| Inteligência | [/inteligencia](https://futuros.xyz/inteligencia?lang=pt) | Hub que reúne as superfícies analíticas. | 4 |
| Briefing | [/briefing](https://futuros.xyz/briefing?lang=pt) | Relatório gerado com proveniência. | 3 · 4 |
| Resumo | [/resumen](https://futuros.xyz/resumen?lang=pt) | Resumo executivo imprimível. | 3 · 4 |

## Governança e democracia {#gobernanza-y-democracia}

Observatórios citados a serviço de reguladores e instituições. O coração do [Pilar 3](../pilares/gobernanza-y-democracia).

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Governança (hub) | [/governance](https://futuros.xyz/governance?lang=pt) | Ponto de entrada para os observatórios de governança. | 3 |
| Observatório democrático | [/gobernanza/observatorio](https://futuros.xyz/gobernanza/observatorio?lang=pt) · [/gobernanza/observatorio/metodologia](https://futuros.xyz/gobernanza/observatorio/metodologia?lang=pt) | Índice de Resiliência Democrática: 3 subíndices (19 indicadores citados: estado de direito, anticorrupção, integridade democrática) + painel de retrocesso + página pública de metodologia e falseabilidade. | 3 |
| Regulação | [/gobernanza/regulacion](https://futuros.xyz/gobernanza/regulacion?lang=pt) | Rastreador de leis de IA e clima: **2.257 instrumentos** (2.088 verificados, 169 marcados `synthetic` e excluídos do índice) sobre 6 catálogos conectados, 10 eixos, 25 países, Índice de Cobertura Regulatória (ICR), camada temporal. | 3 |
| Eleições | [/gobernanza/elecciones](https://futuros.xyz/gobernanza/elecciones?lang=pt) | Monitoramento eleitoral por país. | 3 |
| Transparência | [/gobernanza/transparencia](https://futuros.xyz/gobernanza/transparencia?lang=pt) | Indicadores de transparência e dados abertos de governo. | 3 |
| Constitucional | [/gobernanza/constitucional](https://futuros.xyz/gobernanza/constitucional?lang=pt) | Marcos constitucionais (Constitute) como base da regulação a partir de tradições legais próprias. | 3 |
| IA (governança) | [/gobernanza/ia](https://futuros.xyz/gobernanza/ia?lang=pt) | Panorama de governança de IA por país. | 3 |
| Oracle | [/gobernanza/oracle](https://futuros.xyz/gobernanza/oracle?lang=pt) | Interrogação citada do corpus de governança. | 3 · 2 |
| Propostas | [/gobernanza/propuestas](https://futuros.xyz/gobernanza/propuestas?lang=pt) · /governance/propuestas/$id | Propostas de política citadas; cada uma com sua página de detalhe (fios de emenda, votos, rodapé de proveniência). | 3 |

Todas essas rotas respondem também sob o alias em espanhol **`/gobernanza…`** (por exemplo
[/gobernanza/regulacion](https://futuros.xyz/gobernanza/regulacion?lang=pt)): é a mesma página
servida por dois caminhos, não duas implementações. `/governance…` segue sendo a rota canônica
(os links já compartilhados e as citações do assistente apontam para lá), de modo que o alias
acrescenta acesso sem quebrar nada.

## Economia AGI e cômputo {#economia-agi-y-computo}

A lente de decisão pós-AGI e a soberania de infraestrutura. Parte do [Pilar 4](../pilares/inteligencia-de-frontera).

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Economia AGI | [/economia-agi](https://futuros.xyz/economia-agi?lang=pt) | Lente de complementos escassos pós-AGI: 6 dimensões citadas + sliders de capital/posição líquida + presets de cenário. | 4 |
| Soberania de cômputo | [/soberania-computo](https://futuros.xyz/soberania-computo?lang=pt) | Índice de prontidão de cômputo (energia + conectividade + capital) para 25 países, e o custo da pilha soberana para os 33 da CELAC, com a comparação fiscal, elétrica e de aluguel. | 4 · 2 |
| Dependência | [/dependencia](https://futuros.xyz/dependencia?lang=pt) | Dependências comerciais e tecnológicas (UN Comtrade), postura não alinhada. | 4 |
| Foresight | [/foresight](https://futuros.xyz/foresight?lang=pt) | Cenários prospectivos. | 4 |
| Horizonte 2035 | [/horizonte-2035](https://futuros.xyz/horizonte-2035?lang=pt) | Trajetórias rumo às metas 2035. | 4 · 3 |

## Pulso e sinais {#pulso-y-senales}

Movimento em tempo quase real: anomalias, convergência, instabilidade, percepção social.

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Pulso | [/pulso](https://futuros.xyz/pulso?lang=pt) | Pulso social por estado e país (GDELT + fontes latentes). | 4 · 3 |
| Convergência | [/convergencia](https://futuros.xyz/convergencia?lang=pt) | Convergência σ/β entre países e trajetórias. | 4 |
| Instabilidade | [/inestabilidad](https://futuros.xyz/inestabilidad?lang=pt) | Nowcast de instabilidade. | 3 |
| Triangulação | [/triangulacion](https://futuros.xyz/triangulacion?lang=pt) | Contraste do mesmo fato entre fontes independentes. | 1 · 4 |
| Movimentos | [/movimientos](https://futuros.xyz/movimientos?lang=pt) | Detecção de mudanças materiais nas séries. | 4 |
| Percepção | [/percepcion](https://futuros.xyz/percepcion?lang=pt) | Percepção cidadã comparada. | 3 |

## Prioridades e estratégia {#prioridades-y-estrategia}

Do dado à decisão regional: prioridades, consenso, coalizões.

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Prioridades | [/prioridades](https://futuros.xyz/prioridades?lang=pt) | Prioridades regionais comparadas e citadas. | 3 |
| Estratégia | [/estrategia](https://futuros.xyz/estrategia?lang=pt) · [/estrategia/regional](https://futuros.xyz/estrategia/regional?lang=pt) | Marco estratégico e seu recorte regional. | 3 · 4 |
| Consenso | [/consenso](https://futuros.xyz/consenso?lang=pt) | Votação anônima estilo Pol.is (degrada para local se não houver backend). | 3 |
| Coalizões | [/coaliciones](https://futuros.xyz/coaliciones?lang=pt) | Mapa de coalizões de atores. | 3 |

## Pilotos e financiamento {#pilotos-y-financiamiento}

Design bancável: pilotos, portfólio, instrumentos, simulações, casos.

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Pilotos | [/pilotos](https://futuros.xyz/pilotos?lang=pt) · [/pilotos/$slug](https://futuros.xyz/pilotos?lang=pt) · [/pilotos/compare](https://futuros.xyz/pilotos/compare?lang=pt) · [/pilotos/portfolio](https://futuros.xyz/pilotos/portfolio?lang=pt) | Catálogo de pilotos bancáveis, ficha por piloto, comparação e portfólio. | 4 · 3 |
| Enviar piloto | [/enviar-piloto](https://futuros.xyz/enviar-piloto?lang=pt) · [/enviar-piloto/cola](https://futuros.xyz/enviar-piloto/cola?lang=pt) | Intake de propostas de piloto e sua fila. | 1 · 4 |
| Instrumentos | [/instrumentos](https://futuros.xyz/instrumentos?lang=pt) | Instrumentos de financiamento disponíveis. | 4 |
| Simulações | [/simulaciones](https://futuros.xyz/simulaciones?lang=pt) | Simulações de financiamento e custeio. | 4 |
| Casos | [/casos](https://futuros.xyz/casos?lang=pt) · [/casos/$slug](https://futuros.xyz/casos?lang=pt) | Casos de referência. | 4 · 3 |

## Personas {#personas}

Os atores do ecossistema regional, com grafo de influência.

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Personas | [/personas](https://futuros.xyz/personas?lang=pt) · [/personas/$id](https://futuros.xyz/personas?lang=pt) | Diretório de perfis de atores (tomadores de decisão, reguladores, setor privado, sociedade civil). | 3 · 4 |
| Rede de personas | [/personas/red](https://futuros.xyz/personas/red?lang=pt) | Grafo de influência D3 baked (`_graph.json`). | 3 |
| Comparar personas | [/personas/compare](https://futuros.xyz/personas/compare?lang=pt) | Comparação de perfis. | 3 |

## Clima {#clima}

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Ação climática | [/accion-climatica](https://futuros.xyz/accion-climatica?lang=pt) | Índice de ação climática (IAC) sobre 25 países: mitigação, adaptação, risco (CCKP, ND-GAIN, OpenAQ). | 4 · 3 |

## Dados e confiança {#datos-y-confianza}

As superfícies que tornam a plataforma auditável. Detalhe em [Proveniência e citações](./procedencia) e [Metodologia e honestidade](./metodologia).

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Contribuir | [/contribuir](https://futuros.xyz/contribuir?lang=pt) | Aporte de dados com consentimento granular e recibo de proveniência verificável; o e-mail nunca é armazenado. Núcleo do [Pilar 1](../pilares/fideicomiso-de-datos). | 1 |
| Como funciona | [/como-funciona](https://futuros.xyz/como-funciona?lang=pt) | Percurso técnico e visual para parceiros: como capturamos, verificamos, protegemos e publicamos dados, com status declarado por etapa e laboratórios que recalculam recibos no navegador. Ver [Como funciona](./como-funciona). | 1 |
| Dados abertos | [/datos-abiertos](https://futuros.xyz/datos-abiertos?lang=pt) | Download da API pública (JSON/CSV/SDMX-CSV/XLSX) sob um contrato aditivo. | 1 · 4 |
| Metodologia | [/metodologia](https://futuros.xyz/metodologia?lang=pt) | O Protocolo Futuros: como cada cifra é construída, citada e verificada. | 1 · 3 |
| Dicionário | [/diccionario](https://futuros.xyz/diccionario?lang=pt) | Glossário de indicadores e métricas. | 1 |
| Linhagem | [/linaje](https://futuros.xyz/linaje?lang=pt) | Linhagem de dados: origem e transformações de cada série. | 1 |
| Confiança | [/confianza](https://futuros.xyz/confianza?lang=pt) | Escores de confiança e saúde do dado por indicador. | 1 · 2 |
| Incerteza | [/incertidumbre](https://futuros.xyz/incertidumbre?lang=pt) | Superfície explícita de incerteza e vintage das cifras. | 1 |
| Lacunas de dados | [/vacios](https://futuros.xyz/vacios?lang=pt) | Registro público do que o corpus **não** tem. Quando uma ferramenta do corpus volta vazia, o assistente abre um ticket; a página os lista ordenados por demanda, porque essa ordem é a fila de ingestão. Os tickets são anônimos: levam país, eixo, conjuntos vazios e indicadores ausentes, nunca a pergunta. Servido por `GET /api/backlog` (ver [API pública](../dev/public-api#backlog-—-api-backlog)). | 1 · 4 |
| Ontologia | [/ontologia](https://futuros.xyz/ontologia?lang=pt) | Grafo de entidades do ecossistema. | 1 · 4 |
| Instituições | [/instituciones](https://futuros.xyz/instituciones?lang=pt) | Interoperabilidade multilateral (SDMX/SDG/M49/DCAT) e insígnias institucionais. | 1 · 4 |

## Alertas e calendário {#alertas-y-calendario}

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Alertas | [/alertas](https://futuros.xyz/alertas?lang=pt) | Assinatura de alertas com confirmação por e-mail (Mailgun), ao vivo. O digest semanal é publicado como JSON (`GET /api/alerts-digest`) e o cron das segundas-feiras, 13:00 UTC, o distribui apenas a webhooks configurados; a entrega automática por e-mail está em preparação (roteiro). Degrada para `mailto` se não houver backend. | 4 · 3 |
| Calendário | [/calendario](https://futuros.xyz/calendario?lang=pt) | Calendário de eventos e publicações. | 3 · 4 |

## Embeds {#embeds}

Superfícies embutíveis e white-label para reúso externo (`CSP frame-ancestors *`).

| Superfície | Rota | O que faz | Pilar |
|---|---|---|---|
| Embed stat / chart / board | [/embed/stat](https://futuros.xyz/embed/stat?lang=pt) · [/embed/chart](https://futuros.xyz/embed/chart?lang=pt) · [/embed/board](https://futuros.xyz/embed/board?lang=pt) | Cartão, gráfico ou painel embutível, white-label via `?accent=&brand=&theme=`; conservam a citação reconstruída. | 4 |
| Construtor de embeds | [/incrustar](https://futuros.xyz/incrustar?lang=pt) | Gerador visual do código de incorporação. | 4 |

---

Existem ainda duas superfícies de operador fora deste índice público: `/admin/buzon` (caixa de entrada do intake de pilotos) e `/admin/inconsistencies` (relatórios de inconsistência).

**Outreach hop (GTM).** `https://futuros.xyz/o/{token}` é um 302 first-party, não uma página: o token é opaco (UUID); o mapa token→destino vive no env `OUTREACH_REDIRECTS` (Data, não o repo); destino allowlist `futuros.xyz` / `docs.futuros.xyz` / `v2.futuros.xyz`. O hop faz `$identify` no PostHog com o token como `distinct_id` (`identify_reason=hop_mint`) e emite `hop_redirect` (host/path de destino). Um `OUTREACH_ROSTER` opcional pode gravar nome, instituição, e-mail ou `internal` como propriedades de pessoa, nunca como id. Grava o cookie `futuros_o` para re-identificar se a pessoa chegar depois ao produto (`identify_reason=client_session`). Se o destino guardado for um dos shells estáticos de marketing (`/`, `/en`, `/pt`), o hop aterrissa em `/atlas`, preservando idioma e query: esses shells são servidos direto do filesystem e a SPA nunca inicia ali, então o visitante não conseguiria iniciar sessão nem chat, e `hop_redirect` registra a aterrissagem real, não o destino guardado. Destinos de `docs.futuros.xyz` nunca são reescritos (lá não existe `/atlas`) e recebem o token via `?o=`. Forma do env e 404s: [self-hosting](../dev/self-hosting#outreach-hop).

Para os detalhes internos de como tudo isso é preenchido e verificado, siga com [O pipeline de dados](./pipeline-de-datos), [Proveniência e citações](./procedencia), [O assistente](./asistente) e [Metodologia e honestidade](./metodologia).
