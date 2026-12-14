---
title: Fontes públicas
description: Instituições das quais o Futuros ingere indicadores de desenvolvimento para o Atlas — 25 países + LATAM, 10 eixos, 260 células; cada cifra cita o registro primário.
---

# Fontes públicas

O Futuros é um **atlas de indicadores de desenvolvimento** para a América Latina. Não é um índice de dados abertos nem um índice de inteligência artificial responsável. Cada cifra na tela cita o registro primário. Se uma fonte de espaço cívico não está nesta página, não está no Atlas: essa ausência é o dado.

O produto vivo cobre **25 países + LATAM, 10 eixos e 260 células**. A procedência é de dois cliques (um clique abre a referência; o segundo leva ao registro país + indicador, não a uma landing genérica) e o build falha se um link de citação aponta para uma landing genérica. O detalhe dessa maquinaria está em [Procedência e citações](./procedencia). Como o dado entra no corpus está em [O pipeline de dados](./pipeline-de-datos).

## Cobertura do Atlas {#cobertura-del-atlas}

Os 25 países do Atlas são ARG, BLZ, BOL, BRA, CHL, COL, CRI, CUB, DOM, ECU, GTM, GUY, HND, HTI, JAM, MEX, NIC, PAN, PER, PRY, SLV, SUR, TTO, URY, VEN, mais a linha regional LATAM.

As Bahamas e Barbados têm fichas NSO no repositório; não fazem parte das 260 células.

## OGDILAC nos eixos

O que o Observatório de Governo Digital da América Latina e do Caribe (BID) publica entra nos dez eixos como indicadores comuns, com sua citação, seu ano e a mesma regra do índice de qualquer outra série. Não há um bloco OGDILAC à parte na ficha de país. Entram 32 séries. O DGI (escala 0–1) e o GCI restaurado para 0–100 vão para governança democrática; o NRI restaurado para 0–100 vai para infraestrutura. As cinco partes da lista de habilitadores entram como proporção em sim: institucionalidade, marco normativo e serviços em governança democrática, talento em educação, infraestrutura digital em infraestrutura. A proporção única da lista inteira não entra. Os subíndices entram nos mesmos eixos que seu índice, com o ano da última edição: GAIR (6) e ILIA (3) em governança democrática e inovação, NRI (4) em infraestrutura, GCI (5, cada um sobre 20, que somam o total) e DGI (6) em governança democrática. EGDI, GTMI e seus componentes, e os totais de ILIA e GAIR já vêm da fonte primária e não são reingeridos. As posições mundiais e regionais que o OGDILAC imprime não são trasladadas: a comparação entre países é feita pela plataforma com seus próprios dados. A lista de 44 habilitadores (com estado e link de evidência) e a lista de confiança aparecem na ficha de país de governança de IA, junto à governança e à regulação com link oficial; os sistemas de IA do setor público só mostram a contagem, porque esse catálogo não traz URL por sistema. Cada habilitador com um link http entra no corpus de citações, um registro por país e habilitador. Junto aos pilotos do país listam-se os projetos do BID em implementação ou preparação, e essa contagem não entra no índice. O GAIR 2025 total que o OGDILAC imprime não entra: a tabela de rankings 2025 da Oxford não traz um total geral. O extrato cobre 24 países do atlas; Cuba não está no OGDILAC, e Bahamas e Barbados estão no OGDILAC mas não no atlas. Corte lido em 2 de outubro de 2026.

## Multilateral e sistema ONU (ingestão viva) {#multilateral-y-sistema-onu-ingesta-viva}

- Banco Mundial: Open Data / WDI, Capital Humano, PIP (pobreza em linhas internacionais), BOOST, Findex, GovTech, educação/social, infraestrutura/comércio, projetos
- CEPALSTAT / CELADE (CEPAL): demografia comparável para os 25; também pobreza, Gini, gasto público social, Observatório de Igualdade de Gênero
- OMS · Global Health Observatory
- OPAS · Indicadores Básicos
- UNICEF Data Warehouse (imunização, parto qualificado, água, saneamento, antenatal, amamentação)
- Estimativas conjuntas de desnutrição (UNICEF / OMS / Banco Mundial)
- UNESCO UIS
- OIT · ILOSTAT (informalidade, desemprego, NEET, participação laboral, pobreza laboral, proteção social)
- FAO · FAOSTAT
- ACNUR · Refugee Data Finder
- UNODC · Crime & Criminal Justice
- ONU · Base de dados ODS
- UNCTAD / UNCTADstat
- OMC (comércio de mercadorias e serviços, via DBnomics)
- FMI · World Economic Outlook e PortWatch
- OCDE · Estatísticas tributárias na ALC
- UIT Data Hub

## Clima, energia, desastres, conectividade {#clima-energia-desastres-conectividad}

- Climate Watch (WRI / CAIT)
- Climate TRACE
- Ember · eletricidade anual
- IRENA · capacidade renovável
- EIA International
- GDACS
- INFORM (JRC, via HDX)
- OpenAQ
- USGS · sismos
- Global Energy Monitor
- Cloudflare Radar
- APNIC Labs · IPv6
- TeleGeography · cabos submarinos

## Governança, justiça, conflito {#gobernanza-justicia-conflicto}

- V-Dem
- International IDEA · Global State of Democracy e participação eleitoral
- World Justice Project · Rule of Law Index
- Bertelsmann Transformation Index
- Transparency International · CPI
- Political Terror Scale
- UCDP · Georeferenced Event Dataset
- Fragile States Index (Fund for Peace)

## Economia, desigualdade, ciência {#economia-desigualdad-ciencia}

- World Inequality Database
- OpenAlex
- GitHub Innovation Graph
- Our World in Data (camada de séries; não substitui a citação primária)
- PeeringDB
- Yale Environmental Performance Index
- Green Climate Fund, IFC, MIGA (projetos / garantias)

## Escritórios nacionais e observatórios {#oficinas-nacionales-y-observatorios}

Cabeados com endpoint próprio, além de uma camada curada NSO / banco central:

- Costa Rica: Programa Estado de la Nación; INEC
- Brasil: IBGE · Síntese de Indicadores Sociais
- Argentina: INDEC · Séries de Tempo
- Uruguai: INE + MIDES / Observatório Social
- Chile: INE.Stat
- Colômbia: DANE
- México: SESNSP (incidência delitiva); INEGI como NSO
- Equador: INEC
- Peru: INEI e BCRP
- Paraguai: INE · EPHC
- Bolívia: INE / BCB
- Honduras: INE · EPHPM

Diretório NSO dos 25 (demografia regional entra por CEPALSTAT): INDEC (ARG), SIB (BLZ), INE (BOL), IBGE (BRA), INE (CHL), DANE (COL), INEC (CRI), ONEI (CUB), ONE (DOM), INEC (ECU), INE (GTM), Bureau of Statistics (GUY), INE (HND), IHSI (HTI), STATIN (JAM), INEGI (MEX), INIDE (NIC), INEC (PAN), INEI (PER), INE (PRY), ONEC/BCR (SLV), ABS/GBS (SUR), CSO (TTO), INE (URY), INE (VEN).


## Granularidade subnacional brasileira — Base dos Dados {#base-dos-dados}

A [Base dos Dados](https://basedosdados.org) é uma organização brasileira sem fins lucrativos que republica dados públicos do Estado brasileiro padronizados sobre o código municipal do IBGE de 7 dígitos. É um **espelho, não um produtor**: cada cifra foi medida pelo IBGE, pelo Inep, pelo Ministério da Saúde ou pelo Tesouro Nacional. Por isso toda citação desta camada leva **dois links** — a tabela na BD que foi baixada e o registro da agência que a produziu.

É o que leva a camada brasileira de 27 unidades federativas a **5.570 municípios**. Ingerida pela via **sem credenciais** (objetos públicos `one-click-download`); o data lake BigQuery da BD exige projeto de faturamento próprio e não é usado.

| Tabela na BD | Produtor | Granularidade | Cobertura |
|---|---|---|---|
| `br_ibge_pib.municipio` | IBGE · PIB dos Municípios | município | 2002-2021, 5.570 |
| `br_ibge_populacao.municipio` | IBGE · população residente | município | 1991-2021, 5.570 |
| `br_inep_ideb.municipio` · `.uf` | Inep · Ideb | município e UF | 2005-2023, bienal |
| `br_ms_sim.municipio` | Ministério da Saúde · SIM | município | 1996-2019 |
| `br_me_siconfi.uf_receitas_orcamentarias` · `.uf_despesas_funcao` | Tesouro Nacional · Siconfi | UF | 2013-2023 |
| `br_bd_diretorios_brasil.municipio` | Base dos Dados (sobre a malha do IBGE) | município | 5.570 chaves de junção |

**Vintages separados, de propósito.** A BD fica atrás do produtor: seu PIB municipal chega a 2021 enquanto o IBGE/SIDRA já publica 2023 no nível estadual. As duas camadas ficam separadas e **não se misturam** — um valor municipal da BD nunca substitui em silêncio uma cifra estadual mais recente do SIDRA. Cada indicador mantém o seu próprio ano (PIB 2021, Ideb 2023, SIM 2019); não existe um "último dado" combinado.

**Licença e atribuição.** A BD não declara licença por tabela: seu próprio campo `license` lê "desconhecida" ou vem vazio em todas as tabelas que ingerimos, verificado contra seu backend GraphQL em 4 de setembro de 2026. A postura que aplicamos é a do **produtor**, não a do espelho: o que se republica são agregados oficiais brasileiros já publicados — IBGE, INEP, MS/SIM, STN/SICONFI — abertos sob a Lei de Acesso à Informação (12.527/2011). Por isso a citação dupla não é cortesia, e sim o mecanismo de atribuição: o link da agência é o que carrega a licença. A camada cobre **apenas o Brasil**; não há grão municipal equivalente para os outros 24 países a partir desta fonte.

**O que falta e por quê.** Quatro fatias de alto valor vivem só no BigQuery e ficam **documentadas sem serem assadas** até que exista um `GCP_PROJECT_ID`: receita e despesa municipais do Siconfi (~20 M e ~22 M linhas), o Censo Escolar do Inep por escola e os estabelecimentos de saúde do CNES. Aparecem em `public/data/basedosdados/_index.json` com o SQL que as sondaria. A ausência é o dado; não se preenche.

Detalhe de operação e como puxar de novo: `scripts/sources/basedosdados/README.md`.

## O que não ingerimos {#lo-que-no-ingerimos}

- Global Data Barometer
- Global Index on Responsible AI (GIRAI)
- ACLED e Crunchbase são só citação; não são baked
