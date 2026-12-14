---
title: Pilar 4 — Inteligencia de Frontera
description: La capa de decisión del sector privado — hub de inteligencia, terminal de mercados, workbench de exploración con consola SQL en el navegador, sala de situación, alertas y embeds, lentes de economía post-AGI y soberanía de cómputo, con herramientas de BI encadenadas piloto → financiamiento → decisión, hechas bancables por la procedencia determinista.
---

# Pilar 4 — Inteligencia de Frontera

**La tesis.** Dar al sector privado la inteligencia para acelerar la frontera en América Latina: terminal de mercados e indicadores comparables, exploración y análisis BI con procedencia determinista, lentes de economía post-AGI y soberanía de cómputo, **la capa de decisión que convierte datos verificados en inversión y despliegue de tecnología de frontera**.

Es el cuarto pilar del [ciclo](/pilares/): consume los resultados del [modelo soberano](/pilares/modelo-soberano) (2 → 4), y las empresas que lucran con esta inteligencia pagan al [fideicomiso](/pilares/fideicomiso-de-datos) con datos y tarifas (4 → 1).

::: info En el marco del grant
En la propuesta de tres pilares que Futuros presenta a financiadores, estas superficies se presentan como salidas del **Motor de Gobernanza** (P3), la capa que convierte el corpus gobernado en decisiones. El canon de la plataforma sigue siendo el ciclo de cuatro pilares: el mapeo entre ambos marcos está en [el ciclo de los cuatro pilares](/pilares/).
:::

La capa subnacional suma en 2026-10-15 series ADM1 y país de comportamiento (Anatel, Pix, SII Chile, Conab, CNJ Justiça em Números, ENOE TIL1, ICFES Saber 11, IMSS, PNCP, MapBiomas, INPE PRODES, OSM amenities, SECOP II, SESNSP delitos, SIAP agrícola, TSE comparecimiento, IBGE PNAD Contínua) con citas al registro concreto y sin imputación; ver [pipeline de datos](/plataforma/pipeline-de-datos).

La capa de series país suma en 2026-10-15 evidencia de comportamiento (CEPALSTAT uso del tiempo, UNESCO LLECE ERCE, GBIF ocurrencias, GFW pérdida de cobertura arbórea, GitHub Innovation Graph ampliado; el lote 07: Glottolog, UN Comtrade HS, Digital Policy Alert, EIA IES, Ember emisiones eléctricas, EM-DAT HDX y GEM APS; el lote 08: HRMI ESR, UIT DataHub v3, Índice Lista Roja UICN, LAPOP, Latinobarómetro y Media Cloud Wayback; el lote 09: ReliefWeb HDX, UCDP por tipo de violencia, WDPA vía WDI, OpenAlex facetas OA/ODS y Overture Places; y el lote 10: OCDE PISA, PSMSL nivel del mar, FMI IFS vía DBnomics y OMPI IP Statistics) con citas al registro concreto y sin imputación; ver [pipeline de datos](/plataforma/pipeline-de-datos).

## El corpus de tecnologías de frontera

El archivo `public/data/frontier-indicators/` deja de servir ocho columnas fabricadas (`provenance: "synthesised"`) y publica **97 indicadores citados en diez dominios** (IA/cómputo, semiconductores, nuclear, biotech, quantum, espacio, patentes, investigación/talento, energía/datacenter, industria) para los 25 países. Cada valor sale del parameter-cache con su `citation_id`; un cero que la fuente reporta se etiqueta `sourced-zero`; un país sin fuente lleva `no-source` y `value: null`, nunca un cero inventado. La compuerta `check-frontier-provenance` lo impone en el prebuild.

Cobertura típica del horneado: del orden de 1.200 filas con valor no nulo, ~580 ceros citados y ~630 sin fuente. Spots vivos (octubre de 2026): Brasil 1.884 MWe nucleares (IAEA CNPP), México 1.552 MWe, Chile un cero citado; Epoch AI cuenta 8 clústeres en Brasil y 1 en México.

**Siete ausencias medidas** (confirmadas por sonda, no rellenadas): cómputo de IA instalado en FLOPs por país; densidad robótica IFR en las 25 economías; capacidad de cables submarinos en Tbps (el tier libre de TeleGeography no tiene el campo); registros públicos de despliegue de IA en el Estado; VC deep-tech por país; slots orbitales ITU; adopción de IA a nivel de firma. También quedan fuera a proposito: Overpass/OSM datacenters (el host de ingesta recibe rechazo :443; un fetch fallido no es un cero), `cloud_regions` (las tres fuentes sondadas son `redistribute: false`) y la calle de industry-deployment (ningún indicador horneable). Detalle: `state/FRONTIER_CORPUS_SHIPPED.md`. El chat responde desde `frontier-ranking` / `frontier-country` / `frontier-gaps`; la tarjeta de pilar `PillarExtras` muestra cuatro indicadores reales, no los fabricados.

### La superficie: /frontera

[/frontera](https://futuros.xyz/frontera) es la página del corpus: diez dominios, 25 países, cada cifra con su registro de fuente. No reimplementa [/soberania-computo](https://futuros.xyz/soberania-computo) (capacidad de hospedar cómputo); enlaza a esa lente. Lo que muestra:

1. **Cobertura del corpus** (países, indicadores por país, valores citados, ceros obtenidos, celdas sin fuente, fuentes abiertas).
2. **Ausencias medidas** como contenido principal: tarjetas que cuentan cuántos países respondieron cero y cuáles sí reportan un valor (por ejemplo, cero centros de datos de IA frontera en la región; tres países con reactores de potencia operables).
3. **Los diez dominios** (vista por dominio o por país), con tiras por indicador y mapa de cobertura 25×10.
4. **Veredicto del corpus anterior** (retirado / sustituido / mantenido) y el listado de fuentes con licencia de republicación.

Los tres estados se leen de un vistazo, sin colapsar un cero real con una celda vacía:

| Estado | En el JSON | En la UI |
|---|---|---|
| Valor obtenido | `status: "sourced"`, `value` ≠ 0, con `citation_id` | relleno sólido; el número abre su cita |
| Cero de fuente | `status: "sourced-zero"`, `value: 0`, con `citation_id` | lavado plano; se muestra `0` y la cita |
| Sin fuente | `status: "no-source"`, `value: null`, sin cita | trama punteada; se muestra `—`, nunca un cero inventado |

## Por qué la procedencia hace la inteligencia bancable

El argumento central del pilar en una línea: **una cifra citada es una cifra invertible.** Un analista que lleva un número a un comité de inversión, o un oficial de un banco de desarrollo que estructura un instrumento, no puede defender una cifra de una caja negra. Puede defender una cifra que se remonta en dos clics a su fuente primaria. La procedencia determinista no es una característica de cumplimiento, es lo que convierte la inteligencia en algo sobre lo que se puede actuar con dinero real.

Por eso la misma disciplina de fundamentación que sirve a un regulador (pilar 3) sirve a un inversionista (pilar 4): ambos beben del mismo [modelo soberano](/pilares/modelo-soberano) fundamentado en el mismo corpus verificado.

Y el argumento no se pide a ciegas: [/confianza](https://futuros.xyz/confianza) es el reporte público de confianza de la plataforma: cobertura de procedencia, frescura de cada fuente, carga de anomalías, brechas de cobertura, fuentes vencidas y registro de correcciones. La afirmación "una cifra citada es una cifra invertible" es auditable en esa página.

## Las superficies en vivo

### El hub: /inteligencia

[/inteligencia](https://futuros.xyz/inteligencia): la puerta de entrada a todo el pilar: un hub de la suite de BI (el análogo del Launchpad de Bloomberg) que agrupa cada superficie analítica por el trabajo que hace, **explorar · cribar y construir · monitorear · lentes analíticas · confianza y datos**. Hace legible y descubrible la terminal completa en lugar de dejarla dispersa en rutas sueltas.

### Terminal de mercados

[/mercados](https://futuros.xyz/mercados): el screener de mercados: decenas de indicadores comparables entre los 25 países, con ranking, año de corte, índice base 100, exportación a CSV y listas de seguimiento; integra proyecciones del IMF WEO. La vista por país [/mercados/:iso](https://futuros.xyz/mercados) profundiza en una economía concreta. Es la terminal desde la que un analista construye una tesis con cifras trazables.

La semántica exacta de las transformaciones (todo del lado del cliente, en `src/routes/mercados.tsx`):

| Transformación | Semántica | Guardas de honestidad |
|---|---|---|
| Corte «as of» | cada celda toma el **último punto de la serie con año ≤ el año elegido**; si la serie empieza después, la celda queda vacía («—»), nunca se interpola | abre por defecto en `min(año actual − 1, último año observado del WEO)` — la terminal **nunca abre sobre proyecciones** |
| Frontera de proyección WEO | derivada de los propios datos: horizonte = año máximo de cualquier serie WEO; primer año proyectado = horizonte − 5; último observado = horizonte − 6 | se auto-corrige al reingerir un vintage nuevo (horizonte 2030 → observado 2024); toda celda WEO con año ≥ primer proyectado lleva marca de proyección, mueva el slider o no |
| Rebase a 100 | base = valor de la serie en o antes del año base (2015 por defecto); cada punto = `v / base × 100`, redondeado a un decimal | país sin valor base, o con base = 0, se excluye de la trayectoria en vez de graficarse mal |
| Ranking y calor | posición dentro de la cohorte al año de corte, respetando la dirección buena del indicador (si «bajar es mejor», menor valor = mejor rank); calor min–max por columna | los filtros `≥ / ≤` viven en la URL (`f=id:op:val`), así que cada pantalla filtrada es compartible y reproducible tal cual |

### Exploración BI en el navegador

[/explorar](https://futuros.xyz/explorar): el workbench de exploración autoservicio: el analista cruza las métricas que quiera contra los países que quiera sobre un dataset estático de **más de 200 métricas × 25 países**, con vistas de tabla, tendencia y dispersión; normalizaciones (valor crudo, índice base 100, z-score, variación interanual); presets regionales; resaltado cruzado entre vistas; vistas guardadas con nombre; estado compartible por URL; y exportación a CSV/SVG/PNG.

Las cuatro normalizaciones tienen definición exacta y determinista (`src/routes/explorar.tsx`), dos analistas con la misma URL ven el mismo número:

| Modo | Definición | Exclusiones y guardas | Línea de referencia |
|---|---|---|---|
| Crudo | el valor en su unidad original | — | — |
| Índice base 100 | `v / base × 100` a un decimal; base = último valor **en o antes** del año base elegido | serie sin base, o con base = 0, se omite del gráfico | y = 100 |
| Z-score | **por año, entre los países en pantalla**: `(v − media) / σ` (σ poblacional), a dos decimales | σ = 0 → divisor 1 (nunca infinito) | y = 0 |
| Interanual (YoY) | % de cambio vs el año **inmediatamente anterior y consecutivo** — un hueco en la serie corta el cálculo, nunca se salta | sin año previo consecutivo, o con valor previo = 0 → punto vacío | y = 0 | Y para el análisis avanzado, una cuarta vista: una **consola SQL sobre DuckDB-WASM**, cargada bajo demanda al abrir la pestaña, ejecutada **enteramente en el navegador**, sin backend — las consultas no salen de la máquina del analista. Análisis serio, procedencia intacta.

### Sala de Situación

[/sala](https://futuros.xyz/sala): la sala de situación personalizada y citada para quien decide: agrega (nunca duplica) **el ítem más importante de cada capa analítica**: inestabilidad, mayor movimiento, anomalía principal, contradicción entre fuentes, pronóstico más próximo, próxima elección, atención en ascenso, en una sola pantalla ordenada por severidad, con enlace de vuelta a cada superficie completa. Ensamblaje puramente del lado del cliente sobre JSON ya precalculado; cero backend, cero LLM hasta que el usuario elige profundizar en el chat.

### Movimientos

[/movimientos](https://futuros.xyz/movimientos): el detector de movimientos: qué indicadores se movieron, cuánto y en qué dirección, para captar cambios significativos entre países y dimensiones sin barrer tablas a mano.

### Alertas y embeds

[/alertas](https://futuros.xyz/alertas): la lista de interés para alertas: se registra un correo (con país y tema opcionales) y llega una confirmación; el **digest semanal por correo está en preparación**, y la propia página lo dice. Lo que ya opera hoy: un digest de anomalías en JSON en `GET /api/alerts-digest`, y un cron de los lunes (`0 13 * * 1`) que lo distribuye a los webhooks configurados.

Los **embeds white-label** ([/embed/board](https://futuros.xyz/embed/board), `/embed/stat`, `/embed/chart`) permiten incrustar tableros, estadísticas y gráficos con marca y acento propios en sitios de terceros, la inteligencia de Futuros dentro del flujo de trabajo del cliente, no en una pestaña aparte. La procedencia viaja con el embed. Y no hace falta armar la URL a mano: [/incrustar](https://futuros.xyz/incrustar) es el constructor autoservicio, se elige parámetro, país, indicador, tipo y tema, se ve la vista previa en vivo del iframe y se copia el snippet de una línea, siempre con el valor citado y su chip de fuente.

### Lentes estratégicas

- [/economia-agi](https://futuros.xyz/economia-agi): la lente de economía post-AGI: los complementos escasos en un mundo de trabajo cognitivo abundante, con seis dimensiones citadas, sliders de capital y posición neta, y escenarios. Ayuda a un inversionista a razonar sobre dónde se acumula el valor cuando la inteligencia se abarata.
- [/frontera](https://futuros.xyz/frontera): la frontera tecnológica medida (diez dominios, ceros de fuente y ausencias sin inventar). Detalle arriba en [La superficie: /frontera](#la-superficie-frontera).
- [/soberania-computo](https://futuros.xyz/soberania-computo): el índice de soberanía de cómputo para 25 países (energía limpia, conectividad, financiamiento y escala, con la restricción vinculante) y, en el mismo país, el costo de una pila soberana de IA para los 33 estados de la CELAC. Tres niveles de ambición — acceso, capacidad y pila completa — más un polo regional. El modelo resta GPU, cables e IXP que ya existen. Cada cifra del costo enlaza la fuente del estudio verificado del 15 oct 2026. La misma página pone la cuota anual frente al gasto público, la educación, la salud y la I+D, al balance fiscal, a la red eléctrica, al alquiler publicado de una H100 y al grupo EAR del país.
- [/dependencia](https://futuros.xyz/dependencia): el análisis de dependencia comercial y tecnológica (sobre datos de UN Comtrade): de qué y de quién depende cada país, para leer riesgo geopolítico y de cadena de suministro con posición no alineada.
- [/horizonte-2035](https://futuros.xyz/horizonte-2035): el módulo de backcasting: extiende la pendiente histórica de 10 años del índice compuesto de cada país (mínimos cuadrados) hasta 2035 y la compara con una meta que fija el usuario. Es explícitamente una **extrapolación de tendencia**, no un pronóstico, el supuesto se declara en la página y la serie base se muestra completa. La pareja natural de la operación `forecast` del chat, aplicada a la pregunta de fondo del pilar: ¿vamos en trayectoria para 2035?

### Mecanismos de fondo

Dos mecanismos que no tienen ruta propia pero definen lo que esta terminal puede prometer:

- **Motor de pronóstico determinista** (`server/chat/compute.ts`): las proyecciones de la plataforma no las improvisa un LLM, las calcula código auditable por tendencia OLS o por CAGR. Cada resultado sale marcado `projection: true` y citado a los extremos de su ventana de ajuste, y el motor se niega a proyectar con menos de 3 puntos históricos: antes prefiere no responder que fabricar una tendencia. El detalle operación por operación está en [la cadena de decisión](#las-herramientas-de-bi-del-chat-la-cadena-de-decision), justo abajo.
- **Feed institucional por MCP** (`server/mcp/handler.ts`): el corpus gobernado, expuesto a los agentes de IA de terceros (el copiloto interno de un banco de desarrollo o de un ministerio) mediante una exposición cerrada de 15 herramientas de solo lectura. Es allowlist, no denylist: las herramientas de web abierta quedan excluidas y cualquier herramienta nueva fuera del corpus falla cerrada por defecto. La institución pregunta con sus propias herramientas y cada respuesta llega con sus citas. Guía de conexión: [servidor MCP](/dev/mcp).

## Las herramientas de BI del chat: la cadena de decisión

El asistente ([modelo soberano](/pilares/modelo-soberano)) expone herramientas de BI que encadenan el dato hasta la decisión, cada resultado ligado a su fuente:

- **`compute`**: cálculos deterministas sobre las series: `change`, `cagr`, `rank`, `gap_to_frontier`, `correlation`, `forecast`, `explain_change`. `forecast` proyecta por tendencia OLS (banda del 95% desde los residuos dentro de muestra, exige ≥3 puntos históricos) o por CAGR (exige extremos positivos); el resultado sale marcado `projection: true` y los extremos de la ventana de ajuste llevan su `citation_id`: la proyección hereda la procedencia. `explain_change` ordena co-movimientos: la r de Pearson de cada indicador candidato del mismo país contra la serie del sujeto, y lo declara explícitamente como **asociación, no causalidad**.
- **`recommend_action`**: la cadena **piloto → financiamiento → tomador de decisión** (`server/chat/tools-action.ts`). Dado un país (ISO3) y un pilar, camina el grafo del propio corpus con **joins deterministas, cero LLM en la cadena**:
  1. **Piloto**: filtra `pilots/_index.json` por país (primario o alterno) y pilar (primario o etiqueta); puntaje reproducible = 0.6 pilar primario (0.3 etiqueta) + 0.1 país primario + madurez como desempate (`scaling` > `mvp` > `concept`). Sin match → devuelve `pilot: null` con la instrucción explícita de decirlo como brecha, **no de inventar uno**.
  2. **Financiamiento**: las fuentes del propio piloto (con % de participación) más sus instrumentos, unidos por slug contra `financing-instruments/_index.json`: emisor, rango de ticket, elegibilidad y URL de aplicación.
  3. **Decisores**: `personas/_index.json` filtrado por país y afinidad al pilar, descartando mandatos vencidos; puntaje = cercanía a la decisión (capa 1 > 2 > 3) + titular con nombre real sobre placeholder + estado de relación (warm-intro +1 … hostile −1) + readiness + bono si el cargo mismo ES el pilar (ministro de salud para `salud`) + bono ejecutivo. Top 3, cada uno con su `tailored_ask` propio; un ask vacío se devuelve `null` para que el chat redacte uno desde el cargo, nunca un blanco.
- **`get_discoveries`**: el radar proactivo, con dos fuentes: anomalías de `data-health.json` (saltos y caídas interanuales, magnitud = |z-score|) y contradicciones documentadas de `pulse/contradictions.json` (una abierta pesa más que una resuelta). Ranking por magnitud, filtrable por pilar y país, cada hallazgo con su `citation_id`. Es la herramienta detrás de "¿qué debería estar vigilando?".
- Además de las herramientas de recuperación (`search_corpus`, `get_dataset`, `resolve_metric`) que mantienen cada respuesta fundamentada.

La cadena completa, del indicador al decisor:

```mermaid
flowchart TD
  A["Indicador citado del corpus precalculado"] --> B["compute — forecast, explain_change"]
  A --> C["get_discoveries — anomalías y contradicciones"]
  B --> D["Diagnóstico: pilar débil en un país"]
  C --> D
  D --> E["recommend_action — país ISO3 × pilar"]
  E --> F["Piloto mejor calzado (puntaje determinista)"]
  F --> G["Financiamiento: fuentes +<br/>instrumentos con ticket"]
  F --> H["Decisores: los 3 mejor ubicados,<br/>cada uno con su ask"]
  G --> I["Cadena bancable citada:<br/>qué hacer, quién paga, a quién llamar"]
  H --> I
```

Cada flecha es un join sobre activos gobernados del corpus; las citas viajan con el resultado (las cifras del piloto llevan sus `citation_id`, y el capex/opex se declara como estimación de diseño salvo que el piloto esté validado en campo).

::: tip De la cifra a la decisión
El valor del pilar 4 no es mostrar datos bonitos, es cerrar la distancia entre un indicador verificado y una decisión de inversión o de despliegue. La cadena piloto → financiamiento → decisión existe para que la inteligencia no muera en un tablero, sino que se convierta en un proyecto bancable.
:::

## Panel para asignadores de capital

[/asignadores](https://futuros.xyz/asignadores) es la superficie de consulta del pilar 4 para asignadores de capital a gran escala (y decisores de gobernanza). Tres piezas, todas con fuente primaria:

1. **Deltas de instrumentos regulatorios.** Qué cambió en un instrumento nombrado (ley, circular, resolución CMN, Banxico, BCB, CNBV o SFC) frente a su versión anterior, a nivel de disposición y con permalink oficial a ambas versiones. El delta se extrae del registro de modificaciones de la propia autoridad (por ejemplo, el campo de actualizaciones del sistema de normas del BCB, o la frase resolutiva de una circular de Banxico reimpresa en el DOF). Cuando no se pueden obtener ambas versiones de forma verificable (un PDF escaneado sin capa de texto, un listado generado por JavaScript), el registro se publica como "bloqueado" con su razón explícita: un "sin delta verificable" honesto en vez de un cambio inventado. La ficha muestra el cambio más reciente, pero la cadena de modificaciones que cuenta ("N modificaciones registradas") es el registro completo de la autoridad, nunca una lista recortada: un tope silencioso convertiría un instrumento modificado 38 veces en uno modificado 8. Y como no todas esas modificaciones se pudieron parsear a nivel de disposición (muchas solo existen en el PDF oficial), la ficha dice en cuántas hay detalle de disposiciones, para que el total no se lea como si todo estuviera parseado.
2. **Citas de banca central y GEMs.** Los deltas llevan citas a los bancos centrales y reguladores emisores, y las publicaciones de estadísticas de incumplimiento y recuperación del consorcio GEMs se citan como contexto sin reproducir cifras que no se pudieron extraer del PDF oficial. El panel también lista las cifras de banca central ya citadas en el corpus de la plataforma, con su enlace profundo original.
3. **Directorio por eje de política.** Instituciones y cargos públicos citados por país y eje (regulación financiera, sistemas de pago, política monetaria, finanzas abiertas). Un titular se nombra solo cuando una fuente primaria oficial lo acredita (por ejemplo, la firma de la resolución o circular en el texto oficial); si no, la entrada queda a nivel de institución. No es un CRM: solo roles públicos, sin recolección de datos personales.

Los datos viven en `public/data/allocator/` (instantáneas oficiales + bake determinista validado por `scripts/allocator/citation-validator.ts`; el build falla si los deltas publicados dejan de reproducirse byte a byte desde las instantáneas comprometidas). El panel no es una terminal: sin cotizaciones, sin libros de órdenes, sin datos de mercado en tiempo real.

## Series de alta frecuencia aún no publicadas

El 30 de septiembre de 2026 se registraron feeds mensuales y diarios que miden comportamiento, no solo anuarios institucionales: remesas y SPEI de Banxico, tipo de cambio FIX, tasa objetivo, TIIE 28 y reservas; precios de mercado del PMA (HDX) por producto, sin un índice nacional inventado; demanda eléctrica mensual de CAMMESA; mezcla de generación de Ember (renovables, fósil, carbón, demanda e intensidad de CO₂) junto a la generación total que ya existía; y promedios diarios de PM2.5 y PM10 del archivo público de OpenAQ. El 15 de octubre de 2026 se añadieron la carga y los embalses del ONS en Brasil, las remesas mensuales de bancos centrales en Guatemala, El Salvador, Honduras y República Dominicana, el dengue semanal de la OPS/PAHO y las columnas diarias de CO y NO2 de Sentinel-5P TROPOMI. Viven en la vía HF (`ingest-hf.ts`). No se sirven en la terminal: la compuerta de publicación sigue admitiendo solo NASA POWER, hasta que una superficie los consuma. Cada valor omitido (país sin mes fresco, estación con pocas horas, serie Banxico en N/E, órbita satelital fallida) se deja fuera; no se interpola.

## El retorno al ciclo

Las empresas que lucran con esta inteligencia pagan al [volante](/pilares/) con datos y con tarifas (4 → 1): financian la operación y aportan sus propios conjuntos de datos al [fideicomiso](/pilares/fideicomiso-de-datos), reclutando la siguiente cohorte de contribuyentes. La inteligencia de frontera no es el final de la cadena, es lo que hace que el ciclo se pague a sí mismo.

## Superficies relacionadas

- [/inteligencia](https://futuros.xyz/inteligencia): el hub que organiza toda la suite
- [/mercados](https://futuros.xyz/mercados) · [/explorar](https://futuros.xyz/explorar) · [/movimientos](https://futuros.xyz/movimientos) · [/sala](https://futuros.xyz/sala)
- [/alertas](https://futuros.xyz/alertas) · [/incrustar](https://futuros.xyz/incrustar) · [/embed/board](https://futuros.xyz/embed/board) · [/confianza](https://futuros.xyz/confianza)
- [/economia-agi](https://futuros.xyz/economia-agi) · [/frontera](https://futuros.xyz/frontera) · [/soberania-computo](https://futuros.xyz/soberania-computo) · [/dependencia](https://futuros.xyz/dependencia) · [/horizonte-2035](https://futuros.xyz/horizonte-2035)
- [/incertidumbre](https://futuros.xyz/incertidumbre): los índices de democracia de V-Dem con su intervalo creíble como banda sombreada: incertidumbre de medición real, no un punto que finge precisión. [/simulaciones](https://futuros.xyz/simulaciones): el simulador de intervenciones de frontera: cada problema regional persistente con su piloto modelado, re-ejecutable ajustando alcance, países, mezcla de capital y ruta tecnológica.
- Referencia técnica para integradores: [API pública v1](/dev/public-api), [servidor MCP](/dev/mcp), [embeds y white-label](/dev/embeds).

Vuelve al [ciclo de los cuatro pilares](/pilares/) para ver cómo este pilar recluta la siguiente vuelta del volante.
