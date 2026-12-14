---
title: Fuentes públicas
description: Instituciones de las que Futuros ingiere indicadores de desarrollo para el Atlas — 25 países + LATAM, 10 ejes, 260 celdas; cada cifra cita el registro primario.
---

# Fuentes públicas

Futuros es un **atlas de indicadores de desarrollo** para América Latina. No es un índice de datos abiertos ni un índice de inteligencia artificial responsable. Cada cifra en pantalla cita el registro primario. Si una fuente de espacio cívico no está en esta página, no está en el Atlas: esa ausencia es el dato.

El producto vivo cubre **25 países + LATAM, 10 ejes y 260 celdas**. La procedencia es de dos clics (un clic abre la referencia; el segundo lleva al registro país + indicador, no a una landing genérica) y el build falla si un enlace de cita apunta a una landing genérica. El detalle de esa maquinaria está en [Procedencia y citas](./procedencia). Cómo entra el dato al corpus está en [El pipeline de datos](./pipeline-de-datos).

## Cobertura del Atlas

Los 25 países del Atlas son ARG, BLZ, BOL, BRA, CHL, COL, CRI, CUB, DOM, ECU, GTM, GUY, HND, HTI, JAM, MEX, NIC, PAN, PER, PRY, SLV, SUR, TTO, URY, VEN, más la fila regional LATAM.

Bahamas y Barbados tienen fichas NSO en el repositorio; no forman parte de las 260 celdas.

## OGDILAC en los ejes

Lo que publica el Observatorio de Gobierno Digital de América Latina y el Caribe (BID) entra a los diez ejes como indicadores comunes, con su cita, su año y la misma regla del índice que cualquier otra serie. No hay un bloque OGDILAC aparte en la ficha de país. Entran 32 series. El DGI (escala 0–1) y el GCI restaurado a 0–100 van a gobernanza democrática; el NRI restaurado a 0–100 va a infraestructura. Las cinco partes de la lista de habilitadores entran como porcentaje de «sí»: institucionalidad, marco normativo y servicios en gobernanza democrática, talento en educación, infraestructura digital en infraestructura. El porcentaje único de toda la lista no entra. Los subíndices entran en los mismos ejes que su índice, con el año de su última edición: GAIR (6) e ILIA (3) en gobernanza democrática e innovación, NRI (4) en infraestructura, GCI (5, cada uno sobre 20, que suman el total) y DGI (6) en gobernanza democrática. EGDI, GTMI y sus componentes, y los totales de ILIA y GAIR ya vienen de su fuente primaria y no se reingresan. Los puestos mundiales y regionales que imprime OGDILAC no se trasladan: la comparación entre países la hace la plataforma con sus propios datos. La lista de 44 habilitadores (con estado y enlace de evidencia) y la lista de confianza se muestran en la ficha de país de gobernanza de IA, junto a la gobernanza y la regulación con enlace oficial; los sistemas de IA del sector público solo muestran el conteo, porque ese catálogo no trae una URL por sistema. Cada habilitador con un enlace http entra al corpus de citas, uno por país y habilitador. Junto a los pilotos del país se listan los proyectos BID en implementación o preparación, y ese conteo no entra al índice. El GAIR 2025 total que imprime OGDILAC no entra: la tabla de rankings 2025 de Oxford no trae un total general. El extracto cubre 24 países del atlas; Cuba no está en OGDILAC, y Bahamas y Barbados están en OGDILAC pero no en el atlas. Corte leído el 2 de octubre de 2026.

## Multilateral y sistema ONU (ingesta viva)

- Banco Mundial: Open Data / WDI, Capital Humano, PIP (pobreza en líneas internacionales), BOOST, Findex, GovTech, educación/social, infraestructura/comercio, proyectos
- CEPALSTAT / CELADE (CEPAL): demografía comparable para los 25; también pobreza, Gini, gasto público social, Observatorio de Igualdad de Género
- OMS · Global Health Observatory
- OPS · Indicadores Básicos
- UNICEF Data Warehouse (inmunización, parto calificado, agua, saneamiento, antenatal, lactancia)
- Estimaciones conjuntas de malnutrición (UNICEF / OMS / Banco Mundial)
- UNESCO UIS
- OIT · ILOSTAT (informalidad, desempleo, NEET, participación laboral, pobreza laboral, protección social)
- FAO · FAOSTAT
- ACNUR · Refugee Data Finder
- UNODC · Crime & Criminal Justice
- ONU · Base de datos ODS
- UNCTAD / UNCTADstat
- OMC (comercio de mercancías y servicios, vía DBnomics)
- FMI · World Economic Outlook y PortWatch
- OCDE · Estadísticas tributarias en ALC
- UIT Data Hub

## Clima, energía, desastres, conectividad

- Climate Watch (WRI / CAIT)
- Climate TRACE
- Ember · electricidad anual
- IRENA · capacidad renovable
- EIA International
- GDACS
- INFORM (JRC, vía HDX)
- OpenAQ
- USGS · sismos
- Global Energy Monitor
- Cloudflare Radar
- APNIC Labs · IPv6
- TeleGeography · cables submarinos

## Gobernanza, justicia, conflicto

- V-Dem
- International IDEA · Global State of Democracy y participación electoral
- World Justice Project · Rule of Law Index
- Bertelsmann Transformation Index
- Transparency International · CPI
- Political Terror Scale
- UCDP · Georeferenced Event Dataset
- Fragile States Index (Fund for Peace)

## Economía, desigualdad, ciencia

- World Inequality Database
- OpenAlex
- GitHub Innovation Graph
- Our World in Data (capa de series; no sustituye la cita primaria)
- PeeringDB
- Yale Environmental Performance Index
- Green Climate Fund, IFC, MIGA (proyectos / garantías)

## Oficinas nacionales y observatorios

Cableados con endpoint propio, además de una capa curada NSO / banco central:

- Costa Rica: Programa Estado de la Nación; INEC
- Brasil: IBGE · Síntesis de Indicadores Sociales
- Argentina: INDEC · Series de Tiempo
- Uruguay: INE + MIDES / Observatorio Social
- Chile: INE.Stat
- Colombia: DANE
- México: SESNSP (incidencia delictiva); INEGI como NSO
- Ecuador: INEC
- Perú: INEI y BCRP
- Paraguay: INE · EPHC
- Bolivia: INE / BCB
- Honduras: INE · EPHPM

Directorio NSO de los 25 (demografía regional entra por CEPALSTAT): INDEC (ARG), SIB (BLZ), INE (BOL), IBGE (BRA), INE (CHL), DANE (COL), INEC (CRI), ONEI (CUB), ONE (DOM), INEC (ECU), INE (GTM), Bureau of Statistics (GUY), INE (HND), IHSI (HTI), STATIN (JAM), INEGI (MEX), INIDE (NIC), INEC (PAN), INEI (PER), INE (PRY), ONEC/BCR (SLV), ABS/GBS (SUR), CSO (TTO), INE (URY), INE (VEN).


## Grano subnacional brasileño — Base dos Dados {#base-dos-dados}

[Base dos Dados](https://basedosdados.org) es una organización brasileña sin fines de lucro que republica datos públicos del Estado brasileño estandarizados sobre el código municipal de IBGE de 7 dígitos. Es un **espejo, no un productor**: cada cifra la midió IBGE, INEP, el Ministério da Saúde o el Tesouro Nacional. Por eso toda cita de esta capa lleva **dos enlaces** — la tabla en BD que se descargó y el registro de la agencia que la produjo.

Es lo que lleva la capa brasileña de 27 unidades federativas a **5.570 municipios**. Se ingiere por la vía **sin credenciales** (objetos públicos `one-click-download`); el lago BigQuery de BD exige proyecto de facturación propio y no se usa.

| Tabla en BD | Productor | Grano | Cobertura |
|---|---|---|---|
| `br_ibge_pib.municipio` | IBGE · PIB dos Municípios | municipio | 2002-2021, 5.570 |
| `br_ibge_populacao.municipio` | IBGE · población residente | municipio | 1991-2021, 5.570 |
| `br_inep_ideb.municipio` · `.uf` | INEP · IDEB | municipio y UF | 2005-2023, bienal |
| `br_ms_sim.municipio` | Ministério da Saúde · SIM | municipio | 1996-2019 |
| `br_me_siconfi.uf_receitas_orcamentarias` · `.uf_despesas_funcao` | Tesouro Nacional · SICONFI | UF | 2013-2023 |
| `br_bd_diretorios_brasil.municipio` | Base dos Dados (sobre malla IBGE) | municipio | 5.570 llaves de unión |

**Vintages separados, a propósito.** BD va por detrás del productor: su PIB municipal llega a 2021 mientras IBGE/SIDRA ya publica 2023 a nivel estatal. Las dos capas se guardan aparte y **no se mezclan** — un valor municipal de BD nunca reemplaza en silencio una cifra estatal más fresca de SIDRA. Cada indicador conserva su propio año (PIB 2021, IDEB 2023, SIM 2019); no existe un «último dato» combinado.

**Licencia y atribución.** BD no declara licencia por tabla: su propio campo `license` lee «desconhecida» o viene vacío en todas las tablas que ingerimos, verificado contra su backend GraphQL el 4 de septiembre de 2026. La postura que aplicamos es la del **productor**, no la del espejo: lo que se republica son agregados oficiales brasileños ya publicados — IBGE, INEP, MS/SIM, STN/SICONFI — abiertos bajo la Lei de Acesso à Informação (12.527/2011). Por eso la doble cita no es cortesía sino el mecanismo de atribución: el enlace a la agencia es el que porta la licencia. La capa cubre **solo Brasil**; no hay grano municipal equivalente para los otros 24 países desde esta fuente.

**Lo que falta y por qué.** Cuatro rebanadas de alto valor viven solo en BigQuery y quedan **documentadas sin hornear** hasta que exista un `GCP_PROJECT_ID`: ingreso y gasto municipales de SICONFI (~20 M y ~22 M filas), el Censo Escolar de INEP por escuela y los establecimientos de salud de CNES. Aparecen en `public/data/basedosdados/_index.json` con el SQL que las probaría. La ausencia es el dato; no se rellena.

Detalle de operación y cómo volver a jalar: `scripts/sources/basedosdados/README.md`.

## Lo que no ingerimos

- Global Data Barometer
- Global Index on Responsible AI (GIRAI)
- ACLED y Crunchbase son solo cita; no se precalculan
