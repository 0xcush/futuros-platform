---
title: Recorrido por la plataforma
description: Índice de todas las superficies de Futuros — atlas, asistente, gobernanza, economía AGI, pulso, prioridades, pilotos, personas, clima, datos y confianza, alertas y embeds — con su ruta y el pilar estratégico que sirve.
---

# Recorrido por la plataforma

Esta página es el índice completo del producto: cada superficie visible en [futuros.xyz](https://futuros.xyz), qué hace, y cuál de [los tres pilares estratégicos](../pilares/) sirve. Los pilares son una lente paralela sobre la plataforma, **1 Fideicomiso de Datos · 2 Inteligencia y frontera · 3 Gobernanza y Democracia**: no la taxonomía sectorial de 10 ejes que vive por debajo. El pilar 2 agrupa inferencia soberana en región y la capa de decisión para el sector privado; el desglose interno en cuatro capas (Modelo Soberano + Inteligencia de Frontera) vive en las páginas técnicas de [/pilares](https://futuros.xyz/pilares).

Todo lo que sigue corre sobre el mismo sustrato: JSON estático precalculado, ligado uno a uno a su fuente primaria, servido como SPA. La regla es constante en cada pantalla, [toda cifra se remonta a su fuente en dos clics](./procedencia).

**La puerta de entrada.** La raíz de [futuros.xyz](https://futuros.xyz) sirve una landing estática (el postbuild renombra `landing.html`→`index.html`; la SPA vive en `spa.html` vía rewrite); dentro de la SPA, `/` redirige a `/atlas`, la superficie canónica de entrada. La landing presenta los tres pilares; [/pilares](https://futuros.xyz/pilares) profundiza el desglose.

**En todas las páginas.** Algunas capacidades no son una ruta sino cromo global: el lanzador de chat (el asistente está disponible desde cualquier página, no solo /sala), la paleta de comandos (⌘K), el modo PWA instalable con soporte offline, y el parámetro `?lang=` (ES/EN/PT) que se conserva en toda la navegación. La mayoría de las superficies son estáticas puras; **catorce funciones serverless** respaldan las interactivas, el asistente y el protocolo (`chat`, `chat-turns`, `mcp`), el fideicomiso de datos (`contribute`, `revoke`, `intake`), la deliberación (`consensus`, `questions`, `backlog`), las alertas (`alerts-subscribe`, `alerts-digest`), el cribado de políticas (`policy-screen`), el hop de outreach (`o`) y la auditoría de postura (`env-levers`). El detalle vive en los docs de developers.

## Atlas y países

El sustrato de datos comparables: 25 países, 10 ejes sectoriales, series históricas hasta 2000.

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Atlas | [/atlas](https://futuros.xyz/atlas) · [/atlas/$iso](https://futuros.xyz/atlas) | Mapa insignia. La portada regional lleva a un país; cada país tiene su propia ruta (`/atlas/BRA`), con su título, su entrada de historial y su enlace compartible, y es ahí donde viven los 10 ejes y sus indicadores citados. Los enlaces antiguos `?country=` redirigen a la nueva ruta conservando el resto de la consulta. | 2 · 3 |
| Explorar | [/explorar](https://futuros.xyz/explorar) | Banco de exploración self-serve: 625 métricas × 25 países, vistas tabla/tendencia/dispersión, transformaciones (índice=100, z, YoY), export CSV/SVG/PNG, URL compartible — con una consola SQL (DuckDB-WASM) como pestaña bajo demanda; su motor se carga en runtime desde el CDN de jsDelivr y degrada con gracia sin conexión. | 2 |
| Mercados | [/mercados](https://futuros.xyz/mercados) · [/mercados/$iso](https://futuros.xyz/mercados) | Terminal de indicadores comparables tipo screener: ranking, año de corte, índice=100, exportación CSV, watchlist; ficha por país con IMF WEO. | 2 |
| Comparar | [/comparar](https://futuros.xyz/comparar) | Comparación directa de países sobre cualquier indicador. | 2 |
| Correlaciones | [/correlaciones](https://futuros.xyz/correlaciones) | Relaciones entre indicadores, con la advertencia explícita de asociación ≠ causalidad. | 2 |
| Similares | [/similares](https://futuros.xyz/similares) | Países más parecidos por perfil de indicadores. | 2 |
| Índice (constructor) | [/indice](https://futuros.xyz/indice) | Constructor de índices compuestos propios: elige componentes, pesos y normalización (min-max/z) sobre indicadores citados; los 25 países se re-clasifican en vivo, todo client-side. | 2 |
| Índices (transparencia) | [/indices](https://futuros.xyz/indices) | Hub de transparencia de los compuestos publicados (ICF, ISC, IAC, ICR): árbol de pesos y metodología leídos de los propios archivos precalculados. El ICF (goalpost, `scores.json`) se ve en /comparar y en el titular del atlas. | 2 · 3 |

## Asistente e inteligencia

El asistente de chat con anclaje determinista y las salas de síntesis. Detalle completo en [El asistente](./asistente).

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Sala de Situación | [/sala](https://futuros.xyz/sala) | Sala de situación personalizada + chat citado y anclado; top-1 por capa (inestabilidad, movimiento, anomalía, contradicción, pronóstico, elección, atención). | 2 · 3 |
| Inteligencia | [/inteligencia](https://futuros.xyz/inteligencia) | Hub que reúne las superficies analíticas. | 2 |
| Briefing | [/briefing](https://futuros.xyz/briefing) | Informe generado con procedencia. | 3 · 2 |
| Resumen | [/resumen](https://futuros.xyz/resumen) | Resumen ejecutivo imprimible. | 3 · 2 |

## Gobernanza y democracia

Observatorios citados al servicio de reguladores e instituciones. El corazón del [Pilar 3](../pilares/gobernanza-y-democracia).

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Gobernanza (hub) | [/governance](https://futuros.xyz/governance) | Punto de entrada a los observatorios de gobernanza. | 3 |
| Observatorio democrático | [/gobernanza/observatorio](https://futuros.xyz/gobernanza/observatorio) · [/gobernanza/observatorio/metodologia](https://futuros.xyz/gobernanza/observatorio/metodologia) | Índice de Resiliencia Democrática: 3 sub-índices (19 indicadores citados: estado de derecho, anticorrupción, integridad democrática) + tablero de retroceso + página pública de metodología y falsabilidad. | 3 |
| Regulación | [/gobernanza/regulacion](https://futuros.xyz/gobernanza/regulacion) · [/gobernanza/regulacion/instrumentos](https://futuros.xyz/gobernanza/regulacion/instrumentos) | Rastreador de leyes de IA y clima: **2.257 instrumentos** (2.088 verificados, 169 marcados `synthetic` y excluidos del índice) sobre 6 catálogos conectados, 10 ejes, 25 países; Índice de Cobertura Regulatoria (ICR), capa temporal. La vista de instrumentos busca y filtra el índice plano `regulation/_instruments.json` (país, eje, tipo, estado, texto libre). | 3 |
| Filtro de políticas | [/gobernanza/cribado](https://futuros.xyz/gobernanza/cribado) | Analiza una propuesta de política frente al corpus citado (`/api/policy-screen`) — ver [Filtro de políticas](./cribado-politicas). | 3 |
| Elecciones | [/gobernanza/elecciones](https://futuros.xyz/gobernanza/elecciones) | Monitoreo electoral por país. | 3 |
| Transparencia | [/gobernanza/transparencia](https://futuros.xyz/gobernanza/transparencia) | Indicadores de transparencia y datos abiertos de gobierno. | 3 |
| Constitucional | [/gobernanza/constitucional](https://futuros.xyz/gobernanza/constitucional) | Marcos constitucionales (Constitute) como base de la regulación desde tradiciones legales propias. | 3 |
| IA (gobernanza) | [/gobernanza/ia](https://futuros.xyz/gobernanza/ia) | Panorama de gobernanza de IA por país. | 3 |
| Oracle | [/gobernanza/oracle](https://futuros.xyz/gobernanza/oracle) | Interrogación citada del corpus de gobernanza. | 3 · 2 |
| Propuestas | [/gobernanza/propuestas](https://futuros.xyz/gobernanza/propuestas) · /governance/propuestas/$id | Propuestas de política citadas; cada una con su página de detalle (hilos de enmienda, votos, pie de procedencia). | 3 |

Todas estas rutas responden además bajo el alias en español **`/gobernanza…`** (por ejemplo
[/gobernanza/regulacion](https://futuros.xyz/gobernanza/regulacion)): es la misma página
servida por dos caminos, no dos implementaciones. `/governance…` sigue siendo la ruta
canónica (los enlaces ya compartidos y las citas del asistente apuntan ahí), de modo que el
alias añade acceso sin romper nada.

## Economía AGI y cómputo

La lente de decisión post-AGI y la soberanía de infraestructura. Parte del [Pilar 2 — Inteligencia y frontera](../pilares/inteligencia-de-frontera).

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Economía AGI | [/economia-agi](https://futuros.xyz/economia-agi) | Lente de complementos escasos post-AGI: 6 dimensiones citadas + deslizadores de capital/posición neta + presets de escenario. | 2 |
| Soberanía de cómputo | [/soberania-computo](https://futuros.xyz/soberania-computo) | Índice de disposición de cómputo (energía + conectividad + capital) para 25 países, y el costo de la pila soberana para los 33 de la CELAC, con la comparación fiscal, eléctrica y de alquiler. | 4 · 2 |
| Dependencia | [/dependencia](https://futuros.xyz/dependencia) | Dependencias comerciales y tecnológicas (UN Comtrade), postura no alineada. | 2 |
| Foresight | [/foresight](https://futuros.xyz/foresight) | Escenarios prospectivos. | 2 |
| Horizonte 2035 | [/horizonte-2035](https://futuros.xyz/horizonte-2035) | Trayectorias hacia las metas 2035. | 2 · 3 |

## Pulso y señales

Movimiento en tiempo casi real: anomalías, convergencia, inestabilidad, percepción social.

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Pulso | [/pulso](https://futuros.xyz/pulso) | Pulso social por estado y país (GDELT + fuentes latentes). | 2 · 3 |
| Convergencia | [/convergencia](https://futuros.xyz/convergencia) | Convergencia σ/β entre países y trayectorias. | 2 |
| Inestabilidad | [/inestabilidad](https://futuros.xyz/inestabilidad) | Nowcast de inestabilidad. | 3 |
| Triangulación | [/triangulacion](https://futuros.xyz/triangulacion) | Contraste del mismo hecho entre fuentes independientes. | 1 · 4 |
| Movimientos | [/movimientos](https://futuros.xyz/movimientos) | Detección de cambios materiales en las series. | 2 |
| Percepción | [/percepcion](https://futuros.xyz/percepcion) | Percepción ciudadana comparada. | 3 |

## Prioridades y estrategia

Del dato a la decisión regional: prioridades, consenso, coaliciones.

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Prioridades | [/prioridades](https://futuros.xyz/prioridades) | Prioridades regionales comparadas y citadas. | 3 |
| Estrategia | [/estrategia](https://futuros.xyz/estrategia) · [/estrategia/regional](https://futuros.xyz/estrategia/regional) | Marco estratégico y su corte regional. | 3 · 2 |
| Consenso | [/consenso](https://futuros.xyz/consenso) | Votación anónima estilo Pol.is (degrada a local si no hay backend). | 3 |
| Coaliciones | [/coaliciones](https://futuros.xyz/coaliciones) | Mapa de coaliciones de actores. | 3 |

## Pilotos y financiamiento

Diseño bancable: pilotos, portafolio, instrumentos, simulaciones, casos.

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Pilotos | [/pilotos](https://futuros.xyz/pilotos) · [/pilotos/$slug](https://futuros.xyz/pilotos) · [/pilotos/compare](https://futuros.xyz/pilotos/compare) · [/pilotos/portfolio](https://futuros.xyz/pilotos/portfolio) | Catálogo de pilotos bancables, ficha por piloto, comparación y portafolio. | 2 · 3 |
| Enviar piloto | [/enviar-piloto](https://futuros.xyz/enviar-piloto) · [/enviar-piloto/cola](https://futuros.xyz/enviar-piloto/cola) | Intake de propuestas de piloto y su cola. | 1 · 4 |
| Instrumentos | [/instrumentos](https://futuros.xyz/instrumentos) | Instrumentos de financiamiento disponibles. | 2 |
| Simulaciones | [/simulaciones](https://futuros.xyz/simulaciones) | Simulaciones de financiamiento y costeo. | 2 |
| Casos | [/casos](https://futuros.xyz/casos) · [/casos/$slug](https://futuros.xyz/casos) | Casos de referencia. | 2 · 3 |

## Personas

Los actores del ecosistema regional, con grafo de influencia.

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Personas | [/personas](https://futuros.xyz/personas) · [/personas/$id](https://futuros.xyz/personas) | Directorio de perfiles de actores (tomadores de decisión, reguladores, sector privado, sociedad civil). | 3 · 2 |
| Red de personas | [/personas/red](https://futuros.xyz/personas/red) | Grafo de influencia D3 precalculado (`_graph.json`). | 3 |
| Comparar personas | [/personas/compare](https://futuros.xyz/personas/compare) | Comparación de perfiles. | 3 |

## Clima

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Acción climática | [/accion-climatica](https://futuros.xyz/accion-climatica) | Índice de acción climática (IAC) sobre 25 países: mitigación, adaptación, riesgo (CCKP, ND-GAIN, OpenAQ). | 2 · 3 |

## Datos y confianza

Las superficies que hacen auditable a la plataforma. Detalle en [Procedencia y citas](./procedencia) y [Metodología y honestidad](./metodologia).

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Contribuir | [/contribuir](https://futuros.xyz/contribuir) | Aporte de datos con consentimiento granular y recibo de procedencia verificable; el email nunca se almacena. Núcleo del [Pilar 1](../pilares/fideicomiso-de-datos). | 1 |
| Cómo funciona | [/como-funciona](https://futuros.xyz/como-funciona) | Recorrido técnico y visual para socios: cómo capturamos, verificamos, protegemos y publicamos datos, con estado declarado por etapa y laboratorios que recalculan recibos en el navegador. Ver [Cómo funciona](./como-funciona). | 1 |
| Datos abiertos | [/datos-abiertos](https://futuros.xyz/datos-abiertos) | Descarga de la API pública (JSON/CSV/SDMX-CSV/XLSX) bajo un contrato aditivo. | 1 · 4 |
| Metodología | [/metodologia](https://futuros.xyz/metodologia) | El Protocolo Futuros: cómo se construye, se cita y se verifica cada cifra. | 1 · 3 |
| Diccionario | [/diccionario](https://futuros.xyz/diccionario) | Glosario de indicadores y métricas. | 1 |
| Linaje | [/linaje](https://futuros.xyz/linaje) | Linaje de datos: origen y transformaciones de cada serie. | 1 |
| Confianza | [/confianza](https://futuros.xyz/confianza) | Puntajes de confianza y salud del dato por indicador. | 1 · 2 |
| Incertidumbre | [/incertidumbre](https://futuros.xyz/incertidumbre) | Superficie explícita de incertidumbre y vintage de las cifras. | 1 |
| Vacíos de datos | [/vacios](https://futuros.xyz/vacios) | Registro público de lo que el corpus **no** tiene. Cuando una herramienta del corpus vuelve vacía, el asistente abre un ticket; la página los lista ordenados por demanda, porque ese orden es la cola de ingesta. Los tickets son anónimos: llevan país, eje, conjuntos vacíos e indicadores faltantes, nunca la pregunta. Se sirve por `GET /api/backlog` (ver [API pública](../dev/public-api#backlog-—-api-backlog)). | 1 · 4 |
| Ontología | [/ontologia](https://futuros.xyz/ontologia) | Grafo de entidades del ecosistema. | 1 · 4 |
| Instituciones | [/instituciones](https://futuros.xyz/instituciones) | Interoperabilidad multilateral (SDMX/SDG/M49/DCAT) e insignias institucionales. | 1 · 4 |

## Alertas y calendario

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Alertas | [/alertas](https://futuros.xyz/alertas) | Suscripción a alertas con confirmación por email (Mailgun), en vivo. El digest semanal se publica como JSON (`GET /api/alerts-digest`) y el cron de los lunes 13:00 UTC lo distribuye solo a webhooks configurados; la entrega automática por email está en preparación (hoja de ruta). Degrada a `mailto` si no hay backend. | 2 · 3 |
| Calendario | [/calendario](https://futuros.xyz/calendario) | Calendario de eventos y publicaciones. | 3 · 2 |

## Colombia · Sala de Crisis

Una suite de dominio sobre la emergencia del sismo de 2026, con su propio árbol de rutas bajo `/colombia`. **Trece superficies operativas**: situación y reloj, registro de hogares, albergues, servicios, logística, alivios, personas desaparecidas, reconstrucción (con ficha por obra), el libro mayor con cadena de hashes del Fondo Milagro, verificación, briefing y propuesta. Los agregados son reales y citados; **todo registro a nivel de persona u operación es sintético** y va con banner `DATOS DE DEMOSTRACIÓN`. El modelo de procedencia de dos carriles y el mapa de módulos están en [Colombia · Sala de Crisis](./colombia) y su corpus en [Colombia · contenido](./colombia-contenido).

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Sala de Crisis (hub) | [/colombia](https://futuros.xyz/colombia) · [/colombia/reloj](https://futuros.xyz/colombia/reloj) | Centro de mando de la emergencia y reloj de compromisos. | 4 · 3 |
| Fondo Milagro | [/colombia/fondo-milagro](https://futuros.xyz/colombia/fondo-milagro) | Libro mayor del fondo con cadena de hashes: trazabilidad de cada peso. | 3 · 1 |
| Reconstrucción | [/colombia/reconstruccion](https://futuros.xyz/colombia/reconstruccion) · `/$projectId` | Obras de reconstrucción, con ficha por proyecto. | 3 |
| Operación | [/colombia/registro](https://futuros.xyz/colombia/registro) · [/albergues](https://futuros.xyz/colombia/albergues) · [/servicios](https://futuros.xyz/colombia/servicios) · [/logistica](https://futuros.xyz/colombia/logistica) · [/alivios](https://futuros.xyz/colombia/alivios) · [/desaparecidos](https://futuros.xyz/colombia/desaparecidos) | Las capas operativas de la respuesta. | 4 |
| Veeduría y entrega | [/colombia/verificar](https://futuros.xyz/colombia/verificar) · [/briefing](https://futuros.xyz/colombia/briefing) · [/propuesta](https://futuros.xyz/colombia/propuesta) | Verificación ciudadana, briefing y la propuesta al Gobierno. | 3 |

## Embeds

Superficies incrustables y de marca blanca para reuso externo (`CSP frame-ancestors *`).

| Superficie | Ruta | Qué hace | Pilar |
|---|---|---|---|
| Embed stat / chart / board | [/embed/stat](https://futuros.xyz/embed/stat) · [/embed/chart](https://futuros.xyz/embed/chart) · [/embed/board](https://futuros.xyz/embed/board) | Tarjeta, gráfico o tablero incrustable, marca blanca vía `?accent=&brand=&theme=`; conservan la cita reconstruida. | 2 |
| Constructor de embeds | [/incrustar](https://futuros.xyz/incrustar) | Generador visual del código de incrustación. | 2 |

---

Existen además dos superficies de operador fuera de este índice público: `/admin/buzon` (buzón de intake de pilotos) y `/admin/inconsistencies` (reportes de inconsistencia); dos páginas legales, [/privacidad](https://futuros.xyz/privacidad) y [/terminos](https://futuros.xyz/terminos); y el tablero público de vacantes [/roles](https://futuros.xyz/roles), que se sirve **fuera** de la SPA como HTML estático (rewrite propio en `vercel.json`, exento del catch-all).

Varias superficies tienen además una **ruta de detalle** que este índice resume en su fila padre: `/atlas/$iso`, `/mercados/$iso`, `/personas/$id`, `/pilotos/$slug`, `/casos/$slug`, `/gobernanza/propuestas/$id` y `/colombia/reconstruccion/$projectId`. Cada una tiene su propio título, entrada de historial y enlace compartible.

**Hop de outreach (GTM).** `https://futuros.xyz/o/{token}` es un 302 first-party, no una página: el token es opaco (UUID); el mapa token→destino vive en el env `OUTREACH_REDIRECTS` (Data, no el repo); destino allowlist `futuros.xyz` / `docs.futuros.xyz` / `v2.futuros.xyz`. El hop `$identify` en PostHog con el token como `distinct_id` (`identify_reason=hop_mint`) y emite `hop_redirect` (host/path de destino). Un `OUTREACH_ROSTER` opcional puede escribir nombre, institución, correo o `internal` como propiedades de persona, nunca como id. Deja la cookie `futuros_o` para re-identificar si la persona llega después al producto (`identify_reason=client_session`). Si el destino guardado es uno de los shells estáticos de marketing (`/`, `/en`, `/pt`), el hop aterriza en `/atlas` conservando idioma y query: esos shells se sirven desde el filesystem y la SPA nunca arranca ahí, así que el visitante no podría iniciar ni sesión ni chat, y `hop_redirect` registra el aterrizaje real, no el destino guardado. Los destinos de `docs.futuros.xyz` nunca se reescriben (allí `/atlas` no existe) y reciben el token en `?o=`. Forma del env y 404s: [autoalojamiento](../dev/self-hosting#outreach-hop).

Para los detalles internos de cómo se llena y se verifica todo esto, sigue con [El pipeline de datos](./pipeline-de-datos), [Procedencia y citas](./procedencia), [El asistente](./asistente) y [Metodología y honestidad](./metodologia).
