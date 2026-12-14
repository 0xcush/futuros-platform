# `public/data/colombia/real/` — datos reales, procedencia y caveats

Todo lo que hay en este directorio salió de una API pública consultada por
`scripts/colombia/ingest-*.ts`, o —en un solo caso, marcado como tal— se
transcribió de una declaración oficial citada. **Ninguna fila está inventada,
interpolada ni rellenada.** Cuando una fuente no tenía nada que dar, el archivo
se hornea con cero filas y con la razón escrita en `ingest.note`: un resultado
vacío es un hallazgo, y fabricar filas para taparlo destruiría lo único que esta
plataforma realmente vende.

Este directorio es el carril **real**. El carril **fixture**
(`public/data/colombia/fixtures/`) es sintético por diseño y se muestra tras el
banner `DATOS DE DEMOSTRACIÓN`. No se mezclan.

---

## Inventario

| Archivo | Fuente | Filas | Estado | Licencia | Cadencia |
|---|---|---:|---|---|---|
| `seismic-events.json` | USGS FDSN Event Web Service | 5 | `live` | Dominio público (17 U.S.C. §105) | Continua; el catálogo se revisa días después del evento |
| `seismic-catalog.json` | USGS FDSN Event Web Service (M2,5+ desde 2026-08-10) | 3 | `live` | Dominio público (17 U.S.C. §105) | Continua; réplicas nuevas entran al catálogo con horas–días de rezago |
| `shakemap-intensity.json` | USGS ShakeMap (producto del evento us6000tjl2) | 9 | `live` | Dominio público (17 U.S.C. §105) | Por versiones; cada actualización del ShakeMap reemplaza los contornos |
| `shakemap-departments.json` | USGS ShakeMap (grid MMI) + DANE DIVIPOLA (cabeceras) | 5 | `live` | Dominio público (17 U.S.C. §105) · Ley 1712 de 2014 | Sigue la versión del ShakeMap |
| `pager-estimates.json` | USGS PAGER (producto del evento us6000tjl2) | 2 | `live` | Dominio público (17 U.S.C. §105) | Por versiones; PAGER re-emite al refinar la sacudida |
| `dyfi.json` | USGS Did You Feel It (producto del evento us6000tjl2) | 1 | `live` | Dominio público (17 U.S.C. §105) | Continua mientras lleguen reportes ciudadanos |
| `demographics.json` | DANE DIVIPOLA + MinEducación (datos.gov.co) | 126 | `live` | Ley 1712 de 2014 · uso libre con atribución | DIVIPOLA anual; estadísticas educativas anuales |
| `health-facilities.json` | MinSalud REPS (datos.gov.co) | 3.051 | `live` | Ley 1712 de 2014 · uso libre con atribución | Corte periódico del registro (ver `registry_cutoff`) |
| `schools.json` | MinEducación · sedes educativas (datos.gov.co) | 7.313 | `live` | Ley 1712 de 2014 · uso libre con atribución | Anual; el conjunto publicado va rezagado |
| `procurement.json` | SECOP II · Colombia Compra Eficiente (datos.gov.co) | 516 | `live` | Ley 1712 de 2014 · uso libre con atribución | Transaccional; horas de rezago |
| `sitreps.json` | IFRC GO (emergencia 8055) | 7 | `live` | IFRC GO open data · atribución | Continua durante la operación |
| `fiscal.json` | Banco Mundial · World Development Indicators | 6 series | `live` | CC BY 4.0 | Anual, con ~18 meses de rezago |
| `situation-reports.json` | Alocución presidencial 2026-08-12 (transcrita) | 1 | `manual_cited` | Comunicación oficial · uso citado | Puntual — reemplazar por el boletín UNGRD cuando exista |
| `feeds.json` | IFRC GO + GDACS (+ ReliefWeb cuando haya appname) | 8 | `live` | IFRC GO / GDACS open data · atribución | Continua durante la operación |
| `ifrc-appeal.json` | IFRC GO · llamamiento MDRCO036 | 1 | `live` | IFRC GO open data · atribución | El monto financiado se mueve con la operación |
| `gdacs.json` | GDACS (Comisión Europea / ONU) | 1 | `live` | GDACS open data · atribución | El episodio se revisa mientras el evento esté activo |
| `external-trackers.json` | colombiatebusca.com (plataforma ciudadana) | 1 | `live` | Contadores públicos del sitio | El sitio declara su propia hora de actualización |
| `services-status.json` | Boletines Aerocivil 4617/4618/4619 + MinTIC 440209 (en vivo, reverificados) · alocución 2026-08-12 · conteo UNGRD 12 ago · prensa compilada (dossier adle-research) | 33 | `manual_cited` | Comunicación oficial y prensa · uso citado con atribución | Manual; INVIAS/Aerocivil/MinTIC se sondean en cada corrida |
| `pledges.json` | Dossier de prensa consolidada 2026-08-13 (transcrito y validado en cada bake) | 17 | `manual_cited` | Compilación de prensa pública · uso citado | Manual, contra el dossier; reemplazar filas por comunicados primarios cuando sean alcanzables |
| `cat-ddo-terms.json` | Dossier de prensa consolidada 2026-08-13 (§4.8) | 8 | `manual_cited` | Compilación de prensa pública · uso citado | Manual; reemplazar por el documento de préstamo del Banco Mundial cuando se indexe |
| `trm.json` | Superfinanciera · TRM (datos.gov.co `32sa-8pi3`) | 1 | `live` | Ley 1712 de 2014 · uso libre con atribución | Diaria (vigencia certificada) |
| `donation-channels.json` | Prensa oficializada (El Tiempo, Semana, El País Cali) · cuentas autorizadas «Colombia, un solo corazón» + registro negativo | 8 | `manual_cited` | Uso citado con atribución | Puntual — actualizar si Presidencia publica nuevos canales |
| `promesas-tecnologicas.json` | Alocuciones y plan tecnológico publicados (defensoresdelapatria.app, prensa) · compromisos con reloj de 100 días | 12 | `manual_cited` | Uso citado con atribución | Puntual — actualizar en cada hito del reloj (día 30: 2026-09-06) |
| `satellite-damage.json` | Copernicus EMS Rapid Mapping · activación EMSR916 (+ GDACS, UNOSAT) | 7 AOIs · 8 productos | `live` | © Unión Europea, CEMS · atribución obligatoria | Por producto; la activación sigue abierta y hay entregas pendientes |
| `global-initiatives.json` | Dossier comparativo de iniciativas globales 2026-08-13 (26 fuentes primarias: DREAM/Diia, e-Devlet, Ley 20.444, portal CDMX, NRA/HRRP, COR3, ProPublica/CEPR, BID, CoST/OC4IDS, OCP, Person Finder/Ushahidi, InaRISK, Agencia de Reconstrucción de Japón, PDNA/DaLA) | 13 | `manual_cited` | Uso citado con atribución | Puntual — reemplazar fila por fila por documentación primaria cuando sea alcanzable |
| `citation-link-health.json` | Sondeo HTTP de las URLs de `citations-colombia.json` + `citations-real.json` (+ Wayback para caídas) | 55 | `live` | Metadato propio de observabilidad | Manual — `scripts/colombia/check-citation-links.ts`, fuera de prebuild por depender de la red |
| `data-health-colombia.json` | Derivado local: frescura de cada archivo de este directorio (`bake-colombia-health.ts`) | 24 | `live` | — (derivado, sin fuente upstream) | Cada corrida del bake; re-hornear junto a cualquier ingesta |

Las marcas de tiempo exactas de cada ingesta viven dentro de cada archivo, en
`ingest.retrieved_at`. Las fuentes están registradas en
`public/data/colombia/citations-real.json`; `scripts/colombia/check-real-data.ts`
falla si un archivo con filas no declara al menos una cita existente.

### Qué significa cada estado

- **`live`** — la consulta corrió y devolvió filas para la ventana buscada.
- **`live_empty`** — corrió y legítimamente no devolvió nada. Es un dato.
- **`fallback_window`** — la ventana buscada salió vacía y se horneó una ventana
  comparable para demostrar el pipeline. Las filas son reales pero **no** son
  del evento; `isEventTruth()` devuelve `false` y ninguna superficie puede
  contarlas como respuesta a la emergencia.
- **`manual_cited`** — no hay API: cifra transcrita de una fuente oficial citada.
- **`unavailable`** — la fuente no respondió. Cero filas y la razón registrada.

---

## Caveats por archivo

### `seismic-events.json`

- **Es un catálogo telesísmico, no la sismicidad real.** USGS detecta en Colombia
  a partir de ~M4,5. Las 2 réplicas listadas son un **piso**, no el total
  ocurrido: la secuencia M2–M4 la registra la red nacional del SGC, no USGS.
  Ninguna superficie debe decir «solo hubo 2 réplicas».
- **El SGC no fue alcanzable.** Se intentan tres endpoints en cada corrida
  (`sismo.sgc.gov.co`, `sismicidad.sgc.gov.co`, `sismologia.sgc.gov.co`); los
  tres fallaron por conexión desde el host de ingesta. Es la brecha más
  importante de este archivo.
- **Las magnitudes no son comparables entre sí.** El sismo principal es `mww`
  (tensor de momento, M7,4); las réplicas son `mb`, que satura y lee bajo. Cada
  fila lleva su `magnitude_type` precisamente para que nada las reste.
- **Filtro geográfico.** El bbox de Colombia arrastra sismicidad venezolana y
  peruana ajena a esta secuencia; se conservan los eventos atribuidos a Colombia
  por USGS más cualquiera a ≤300 km del epicentro. De 7 eventos en el bbox
  quedaron 5.

#### Discrepancia de hipocentro — sin resolver a propósito

Tres fuentes, tres profundidades, una sola magnitud:

| Fuente | Latitud | Longitud | Profundidad | Magnitud |
|---|---|---|---|---|
| USGS (solución revisada, `us6000tjl2`) | 4,8436 | −76,2422 | **110,3 km** | 7,4 `mww` |
| SGC, según el resumen de IFRC GO | — | San José del Palmar, Chocó | **96 km** | 7,4 preliminar |
| `COLOMBIA_EPICENTER` en `src/types/colombia.ts` (fixtures) | 5,18 | −76,05 | **28 km** | 7,4 |

Las tres se conservan tal como las publica cada fuente. **No se editó ninguna.**
La magnitud coincide en las tres; la profundidad no, y la diferencia importa —
un evento a 110 km es intermedio y por eso un M7,4 fue sobrevivible, mientras que
28 km sería superficial y mucho más destructivo. La constante de las fixtures es
la más alejada de ambas fuentes instrumentales: **una superficie que muestre
profundidad debe leer `seismic-events.json`, no la constante.** Reconciliar
USGS con SGC es un juicio sismológico, no un paso de limpieza de datos.

### `seismic-catalog.json`, `shakemap-intensity.json`, `shakemap-departments.json`, `pager-estimates.json`, `dyfi.json` — capa sísmica profunda

Los cinco los hornea `scripts/colombia/ingest-seismic-deep.ts` desde el catálogo
FDSN y los **productos del evento** us6000tjl2 (feed de detalle del USGS).

- **`seismic-catalog.json` es un piso, no un conteo de réplicas.** M2,5+ desde
  el 2026-08-10 sobre el corredor afectado (lat 2,5–7,5, lng −78,5–−74): 3
  eventos, el principal y 2 réplicas. El mismo caveat telesísmico de
  `seismic-events.json` aplica con más fuerza aquí — por debajo de ~M4,5 USGS no
  detecta, y la secuencia densa M2–M4 vive solo en el catálogo del SGC
  (brecha declarada en `REAL_DATA_GAPS`). Ninguna superficie debe leer estas 3
  filas como «solo hubo 2 réplicas».
- **`shakemap-intensity.json` se simplificó en vértices, nunca en niveles.**
  Isolíneas MMI de 0,5 en 0,5 del `cont_mmi.json` del ShakeMap; decimación
  1:2 de vértices y coordenadas a 3 decimales (~110 m, bajo la resolución del
  grid), con la razón registrada en `ingest.note`. ShakeMap es un **modelo
  instrumental de sacudida**, no un mapa de daño, y se re-emite por versiones:
  el `updateTime` vigente queda en la nota.
- **`shakemap-departments.json` es derivado con método declarado.** Grid MMI
  (resolución media) muestreado por vecino más cercano en la coordenada de la
  cabecera de cada municipio de `demographics.json` (126 cabeceras). Es el
  máximo **entre cabeceras**, no del territorio: un pico de sacudida despoblado
  no aparece. Nada se interpola más allá del vecino más cercano.
- **`pager-estimates.json` son salidas de modelo, jamás conteos.** Alerta PAGER
  y distribuciones de probabilidad por rangos (fatalidades; pérdidas en
  millones de USD — los bins crudos dicen «USD» pero el total puntual de
  `losses.json`, 6.480 M US$, cae exactamente en el bin 1.000–10.000 más
  probable, que es la verificación de la unidad). Se publicaron horas después
  del evento, antes de que existiera un balance: compararlas con las cifras de
  la UNGRD sin etiqueta de modelo es un error de lectura, no un hallazgo.
- **`dyfi.json` es percepción ciudadana, no instrumento.** Total de reportes
  «lo sentí» y CDI máximo; el CDI (intensidad percibida) no es intercambiable
  con el MMI instrumental del ShakeMap. El total sigue creciendo mientras
  lleguen reportes.

### `demographics.json`

- **El campo de población NO es población total.** Es la cohorte escolar de 5 a
  16 años (1.381.285 personas en los 5 departamentos, año 2024), derivada de las
  proyecciones del DANE y publicada por MinEducación. Las proyecciones
  municipales completas del DANE solo existen como descarga de hoja de cálculo
  en dane.gov.co, no por API. Se hornea la cifra real bajo su nombre real
  (`school_age_population_5_16`) en vez de inflarla a un «total» que ninguna
  fuente publicó. Una superficie que necesite totales debe **mostrar la brecha**;
  está declarada en `REAL_DATA_GAPS` (`src/lib/colombia-real-data.ts`).
- **Sin desagregación urbano/rural a nivel de población.** La única señal real
  urbano/rural disponible por API está a nivel de sede educativa (`schools.json`,
  campo `zone`), no de habitantes.
- Cobertura completa: 126 de 126 municipios de los 5 departamentos, los 126 con
  cohorte escolar y con distancia al epicentro calculada.

### `health-facilities.json`

- **Cuenta sedes, no instituciones.** Un prestador puede tener muchas sedes y el
  daño ocurre en sedes. Contar instituciones subestimaría la red.
- **Filtrado a IPS.** De 12.726 sedes REPS en los 5 departamentos, 9.199 son
  profesionales independientes (el consultorio de un odontólogo es una «sede
  habilitada» pero no es un centro de salud). Se hornean solo las 3.051 de clase
  *Instituciones Prestadoras de Servicios de Salud — IPS*. Las clases excluidas y
  sus conteos quedan en `ingest.note`, de modo que el filtro es visible y
  reversible.
- **El REPS es un registro de habilitación, no de afectación.** Sirve de
  denominador para reconciliar los «179 centros de salud con fallas
  estructurales»; no marca cuáles.

### `schools.json`

- **Vigencia 2019.** El directorio nacional publicado en datos.gov.co tiene año
  de referencia 2019 aunque el portal lo republique con fecha reciente. Las 1.819
  sedes afectadas se reconcilian, por tanto, contra un universo desactualizado:
  sirve para ubicar y dimensionar, **no** para afirmar que una sede concreta
  seguía abierta en 2026.
- Mismo criterio sede/establecimiento que en salud.

### `procurement.json`

- **Ventana real de emergencia.** 516 procesos publicados desde el 2026-08-10 por
  entidades de los 5 departamentos (Valle 289, Caldas 118, Quindío 91,
  Risaralda 15, Chocó 3). No hubo que recurrir a ventana sustituta.
- **Solo 2 por urgencia manifiesta**, ambos del municipio de Palestina (Caldas),
  publicados el 2026-08-11: recolección de residuos y kits de mercado. Esa es la
  cifra a vigilar semana a semana — la excepción de contratación de emergencia es
  legítima y es también por donde se pierde el dinero de los desastres. Un 2 hoy
  es lo que hace legible un pico dentro de un mes.
- **Chocó con 3 procesos es un dato, no un error de consulta.** El departamento
  del epicentro es el de menor capacidad contractual instalada del país.
- **Filtro por departamento de la entidad contratante**, porque SECOP no expone
  el DIVIPOLA del proceso. Una entidad nacional contratando obra en Chocó no
  aparece en esta consulta.
- **Una corrida es una foto, no un cierre.** El conjunto se alimenta de la
  plataforma transaccional: un proceso aparece con horas de rezago y su estado
  cambia después de publicado.

### `sitreps.json`

- **ReliefWeb quedó fuera.** La v1 responde HTTP 410 (desmantelada) y la v2
  rechaza cualquier `appname` no aprobado por OCHA, que es un trámite humano y no
  una llave que podamos emitir. El script **lo intenta en cada corrida** y
  registra el rechazo exacto, así que restaurar la cobertura es poner un appname
  aprobado, sin tocar código. La cita `col-reliefweb-api` existe justamente para
  que la brecha sea medible.
- **IFRC GO cubre el mismo terreno y no pide llave.** De ahí salen la emergencia
  8055 (GLIDE EQ-2026-000146-COL), el llamamiento **MDRCO036** (CHF 10.000.000
  solicitados, 0 financiados al momento de la consulta, 24.000 personas objetivo)
  y 5 reportes de situación adjuntos —incluidos el **Reporte Situacional #10 de
  la UNGRD** y el **Flash Update #3 de OCHA**.
- Las cifras de los llamamientos están en **CHF**, no en COP ni USD.

### `fiscal.json`

- **Contexto, nunca impacto.** Son cuentas nacionales anuales con ~18 meses de
  rezago: el dato más reciente de cualquier serie es de 2025 y **no puede**
  reflejar el sismo. Enmarcan el margen de endeudamiento con que el Estado llega
  a la reconstrucción; no miden lo que costó.
- Últimos valores: deuda del gobierno central 71,2 % del PIB (2024); balance
  fiscal −4,64 % del PIB (2024); ingresos 25,85 % del PIB (2024); PIB
  457.410 M US$ (2025); crecimiento 2,64 % (2025); inflación 5,14 % (2025).
- Los años sin observación se omiten; **nunca se interpolan**. Un balance fiscal
  faltante es un hueco en la cobertura del Banco Mundial, y dibujarlo como cero
  inventaría un presupuesto equilibrado.

### `situation-reports.json`

- **Único archivo sin API detrás.** Los 16 contadores se transcribieron
  literalmente de la alocución del 2026-08-12 y se verificaron uno a uno contra
  `col/transcript-adle-2026-08-13.md`. La UNGRD no había publicado el boletín
  correspondiente en formato consultable.
- **La cadena documental termina en la alocución.** El Presidente atribuye las
  cifras al último reporte de la UNGRD, pero ese boletín no es alcanzable: la
  fuente de record es un discurso. El documento oficial más cercano que sí se
  puede enlazar es el «Reporte Situacional #10» de la UNGRD (11 de agosto,
  republicado por IFRC GO), que es un **corte anterior** y por tanto cifras
  menores — corrobora la cadena institucional, no respalda estos números.
- **Una sola fila, a propósito.** La fixture homónima trae además dos cortes del
  10 y 11 de agosto marcados `reconstruido_demo`, inventados para que la UI
  pudiera dibujar una tendencia. Esos no cruzan al carril real. Una superficie de
  tendencia que lea de aquí encontrará un solo punto y debe decirlo: solo hay un
  balance oficial en el registro. `check-real-data.ts` falla si aparece un
  `reconstruido_demo` en este archivo.
- **Reemplazar esta fuente primero** en cuanto exista el boletín del 12 de agosto.

### `feeds.json`

- **Es el feed situacional unificado**, deduplicado por URL: la emergencia de
  IFRC GO (8055), su llamamiento, los 5 reportes de situación adjuntos y la
  alerta GDACS, aplanados a una sola forma (`source`, `org`, `date`, `title`,
  `url`). Se solapa a propósito con `sitreps.json` — este archivo es la vista
  de feed; aquél conserva las cifras del llamamiento por registro.
- **ReliefWeb aporta 0 filas y eso es un hallazgo, no un hueco silencioso.** Se
  intenta en cada corrida con el appname `futuros-colombia`: la v1 responde 410
  (desmantelada) y la v2 rechaza el appname por no estar aprobado por OCHA. La
  consulta horneada en `ingest.endpoints` ya es la definitiva (Colombia +
  terremoto + creados desde 2026-08-10, últimos 50); aprobado el appname, la
  cobertura vuelve sin tocar código.
- Los enlaces de los reportes de situación apuntan al blob de almacenamiento de
  GO (PDF); cuando un adjunto no trae URL de documento, la entrada enlaza a la
  página de la emergencia con un fragmento único.

### `ifrc-appeal.json`

- Un solo llamamiento vinculado a la emergencia 8055: **MDRCO036** —
  CHF 10.000.000 solicitados, **0 financiados** al momento de la consulta,
  24.000 personas objetivo, vigencia 2026-08-11 → 2028-08-31.
- **Los montos están en CHF**, nunca en COP ni USD. `people_targeted` es la
  población objetivo de la operación de la Cruz Roja, no una cifra de afectación.
- El filtro `?event=` de la API de GO es indicativo, no estricto: el script
  re-filtra por el vínculo real al evento antes de hornear.

### `gdacs.json`

- **Alerta roja, puntaje 3** (episodio 2,26). La población expuesta es salida
  de modelo para respuesta temprana — ShakeMap: 1.969.735 personas en MMI≥VII;
  estimación rápida: 2.883.124 — **no** un conteo de afectados. La afectación
  observada vive en `situation-reports.json` y ninguna superficie debe sumar ni
  comparar ambas como si fueran lo mismo.
- La magnitud/profundidad de GDACS proviene de NEIC (USGS): M7,4 a 107 km,
  consistente con la solución revisada de `seismic-events.json` (110,3 km) y
  distinta del SGC (96 km). Se conserva tal como la publica GDACS.

### `external-trackers.json`

- **Plataforma ciudadana, no oficial.** colombiatebusca.com es un registro
  voluntario («ciudadana, voluntaria y sin fines de lucro») que la ciudadanía
  usa en lugar de la ruta estatal; sus expedientes abiertos multiplican por ~15
  la cifra oficial de desaparecidos. Esa brecha es el hallazgo, y la etiqueta
  `label_es` («plataforma ciudadana, no oficial») debe acompañar cualquier
  cifra que salga de aquí.
- **Solo contadores agregados de la portada, nunca expedientes.** Los casos
  individuales son PII y esta plataforma no los ingesta.
- Los contadores se transcriben tal cual los muestra el sitio, **incluso cuando
  no suman** (en la corrida horneada: por localizar + localizadas ≠ registradas,
  con diferencia de 4). Corregirlos sería inventar.
- Si el sitio bloquea la lectura, el script hornea la foto registrada el
  2026-08-13 por el archivo de investigación (5.259/4.211/1.044) marcada
  `research_snapshot`, con la razón en `ingest.note`.

### `services-status.json`

- **No existe una fuente consolidada.** El estado de restauración por sector
  (energía, telecom, vías, aeropuertos, acueductos, conectividad de emergencia)
  está regado entre boletines, alocuciones y prensa. Este archivo es la
  consolidación, con cada fila llevando su propia cita y su propio `as_of` —
  no hay un corte único porque ninguna fuente publica uno.
- **Los boletines de Aerocivil sí estaban en vivo.** Los comunicados 4617 y
  4618 (10 ago) y 4619 (11 ago) — el estado aeropuerto por aeropuerto — y la
  noticia 440209 de MinTIC se alcanzaron desde el host de ingesta, quedaron en
  caché y se **reverifican en cada corrida** contra su frase de carga: si el
  texto del boletín cambia, la corrida lo marca en `ingest.note` en vez de
  sostener la transcripción en silencio.
- **INVIAS respondió 403 (WAF) en ambas páginas sondeadas.** No hay boletín
  vial del evento legible por máquina; la cita `col-invias-red-vial` existe
  para que esa brecha quede medida, igual que la de ReliefWeb en `sitreps.json`.
- **`sin_datos` es un estado de primera clase, no un error.** 9 de los 33
  activos (desglose departamental de telecom fuera de Risaralda, corredores
  Buga–Buenaventura y Cali–Loboguerrero, desglose municipal de acueductos,
  resto de la red eléctrica) circularon en la sala de crisis **sin fuente
  citable alcanzable**: se hornean sin cifra, sin cita y con la razón en
  `note_es`. El validador rechaza una fila `sin_datos` que lleve `pct` o
  `stat_value`, y una fila con datos que no lleve cita.
- **El boletín le gana al rumor.** El Caraño (Quibdó) figuraba «afectado» en el
  encargo de la sala de crisis; el boletín 4619 lo da plenamente operativo como
  aeropuerto controlado. Se hornea lo que dice el boletín y la discrepancia
  queda anotada en la fila.
- **`pct` lleva eje explícito.** `pct_kind: "restaurado"` (Pereira 70 % de
  energía) y `pct_kind: "afectado_pico"` (46,1 % de estaciones base caídas en
  el pico) no son el mismo eje y ninguna superficie debe restarlos entre sí.

### `pledges.json`

- **Las ofertas NO son recibos — esa es la regla de modelado del archivo.** Cada
  fila lleva estatus explícito (`ofrecido` | `confirmado` | `desembolsado` |
  `denegado`) y el checker rechaza cualquier fila multilateral o bilateral
  marcada `desembolsado`: ningún desembolso al Estado consta en el registro. Los
  únicos desembolsos son recaudos de la campaña privada, marcados como tales.
- **Sin API detrás.** No existe fuente consultable para «quién ofreció qué»;
  la fuente de registro es el dossier de prensa consolidada del 2026-08-13
  (secciones 4.8 y 3.10), publicado como extracto citable en
  `corpus/financiamiento-internacional-2026-08-13.json`. En cada bake, las
  filas curadas se validan cadena por cadena contra el texto del dossier cuando
  es alcanzable: una fila que no encuentra sus cadenas **falla el bake**.
- **Los intentos de verificación en vivo quedan registrados**, no maquillados:
  las fuentes primarias (índice de documentos del Banco Mundial, página de la
  activación Copernicus EMSR916, sala de prensa del BID) se sondean **en cada
  bake** y el resultado observado se escribe en `ingest.note` y en la cita
  `col-worldbank-wds-catddo` — este manifiesto no fija un estado. En la corrida
  registrada: el índice del Banco Mundial devolvió documentación CAT DDO de
  2021–2026, incluido un ISR de junio de 2026 (Cat DDO IV, P181256) **anterior
  al sismo** — corrobora el instrumento, no los términos post-sismo, que siguen
  citados del dossier; la página EMSR916 respondió alcanzable; la sala de
  prensa del BID bloquea clientes automatizados (HTTP 403).
- **Disciplina de moneda.** Todo monto lleva `currency` + `unit` explícitos
  (`millones` = 10⁶, `miles` = 10³); «mil millones» = 10⁹ jamás se traduce como
  «billones» (10¹²). Las filas en especie cuantificadas llevan unidad física
  (toneladas) y nunca moneda.
- **Los agregados de prensa no son filas.** El total de USD 1.300 millones en
  ofertas y el consolidado temprano de COP 3.800 millones viven como cifras de
  contexto en el extracto del corpus — sumarlos con la lista por donante
  contaría dos veces.
- **`denegado` está en el registro a propósito.** Las 100 t de El Salvador con
  ingreso denegado se hornean con su cita y su nota, sobrias: una oferta
  rechazada también es parte del balance de la respuesta internacional.
- **Sin cuantificar en el dossier, sin cifra en el archivo.** La ayuda en
  especie de Chile, Perú y Ecuador consta en el dossier solo a nivel de
  donante; esas filas se hornean **sin cantidad** (`amount: null`) en vez de
  importar tonelajes o conteos no verificables desde fuera del registro — cada
  fila afectada lo dice en su `note_es`.

### `cat-ddo-terms.json`

- La tabla completa de términos de la línea CAT DDO del Banco Mundial: monto
  aprobado (USD 200 M), techo (USD 450 M), SOFR + 1,66 %, 5 años de gracia,
  20 de plazo, desembolso hasta 2028-03-01, uso exclusivo terremoto y la
  condición previa (promulgación del decreto art. 215). Es la única pieza del
  paquete internacional con condiciones financieras completas en el registro.
- Misma cadena de procedencia que `pledges.json` (dossier, validado por bake);
  **reemplazar por el documento de préstamo del Banco Mundial** en cuanto la
  operación posterior al sismo aparezca en el índice de documentos (el intento
  de localizarlo corre en cada ingesta y queda en `ingest.note`).

### `trm.json`

- **Una sola fila: la TRM certificada vigente** (COP por USD) al momento de la
  ingesta, viva desde datos.gov.co (`32sa-8pi3`, Superfinanciera). Es la única
  tasa admisible para conversiones COP→USD en la suite: cualquier equivalencia
  mostrada la cita, y si el archivo queda `unavailable` la UI **omite** las
  conversiones en vez de sustituir una tasa de memoria.
- La TRM es una tasa de referencia cambiaria, no la tasa a la que ningún giro
  concreto se liquidó; las equivalencias son ilustrativas y así se presentan.

### `satellite-damage.json`

- **La única evidencia de daño en el carril que no pasa por el Gobierno.** Es la
  activación EMSR916 del servicio Rapid Mapping de Copernicus (solicitada por
  DG ECHO el 10 de agosto, 17:13 UTC), leída del mismo dashboard público que
  alimenta el visor oficial (`rapidmapping.emergency.copernicus.eu/backend/dashboard-api/`).
- **Los conteos son «edificaciones afectadas», no destruidas/dañadas.** La API
  pública de CEMS publica por producto un bloque de estadísticas con totales y
  afectados por categoría; la gradación fina (destruido / dañado / posiblemente
  dañado) vive en los vectores, que solo se distribuyen como shapefiles dentro
  de los ZIP por producto. Sin parser de shapefiles en este repo, los ZIP se
  registran como enlaces y **no** se interpretan: aquí solo hay cifras que CEMS
  publicó como tales.
- **El grading satelital subestima por diseño.** Marca daño visible desde
  arriba (colapsos, escombros, vías bloqueadas) en imagen óptica de muy alta
  resolución; no ve daño estructural sin colapso ni interiores. Sus cifras son
  un piso independiente y verificable, nunca un censo: 182 edificaciones
  afectadas en Pereira conviven sin contradicción con los ~75 colapsos y cientos
  de dañadas de los reportes de campo.
- **Los AOIs reales no son los de los resúmenes de prensa.** La activación
  cubre Western Colombia (ground movement), Northern Cali, Pereira, Cali
  Center, Quibdo Centre, Istmina y Buenaventura — **no hay AOI de Manizales**,
  aunque las notas de prensa iniciales lo listaban. Se hornea lo que la API
  publica.
- **5 de 8 productos seguían pendientes al corte.** Quibdó e Istmina — el
  departamento del epicentro — tenían entrega esperada el 14 de agosto, y el
  producto de movimiento del terreno el 16. La ausencia de cifras de Chocó es
  el estado real de la evaluación, no un hueco del pipeline; re-correr la
  ingesta las recogerá cuando existan.
- **Totales «NA» se hornean como `null`, jamás como 0.** Northern Cali es el
  único AOI con denominador publicado (11.788 edificaciones residenciales, 7
  afectadas); dividir afectadas entre un total que CEMS no publicó inventaría
  un porcentaje.
- **Registros anexos.** GDACS (alerta roja, evento EQ 1557236, GLIDE
  EQ-2026-000146-COL) y el producto de UNOSAT/UNITAR (id 4250, publicado el
  11 de agosto, GLIDE `EQ20260810COL` — el mismo evento con otra grafía).
  También quedó activada la Carta Internacional (activación 1048), algo que
  las notas de investigación previas daban por no confirmado.
- **La atribución es una obligación legal, no una cortesía.** Cualquier
  superficie que muestre estas cifras debe renderizar
  «© Unión Europea, Copernicus Emergency Management Service (CEMS)». El campo
  `attribution` del archivo existe para eso y el gate falla si falta.

### `citation-link-health.json`

- **Observabilidad, no datos del evento.** Cada fila registra el estado HTTP de
  la URL de una cita (HEAD con reintento GET parcial, 10 s de timeout) y, para
  URLs muertas o bloqueadas, la instantánea de Wayback si existe (`archive_url`).
- **Jamás edita ni reemplaza una cita.** Un enlace muerto es un hallazgo que se
  registra; las citas de `citations-colombia.json` y `citations-real.json` no se
  tocan.
- **Corre a mano, nunca en prebuild**: depende de decenas de hosts de terceros y
  un hipo de red no puede tumbar un build. `bun run
  scripts/colombia/check-citation-links.ts`.

### `data-health-colombia.json`

- **Es derivado, no ingerido.** Lo hornea `scripts/colombia/bake-colombia-health.ts`
  leyendo los demás archivos de este directorio: para cada uno registra su
  `ingest.retrieved_at` (bajo el nombre no volátil `source_retrieved_at`), su
  `ingest.status`, el rango de `as_of` por fila cuando existe, y una
  clasificación `fresh | aging | stale` calculada contra la cadencia declarada
  de esa fuente (la columna Cadencia de este manifiesto, codificada en umbrales
  `fresh_days`/`aging_days` por archivo). Los umbrales siguen el ritmo de cada
  fuente: una TRM de hace 3 días está vencida; una serie anual del Banco
  Mundial de hace 3 meses está fresca.
- **`citations: []` a propósito.** No consulta ninguna API y no hay fuente
  upstream que citar; inventar una cita sería peor que ninguna. La procedencia
  de cada cifra vive en el archivo fuente que cada fila nombra.
- **Registro pendiente en `check-real-data.ts`.** No está en `SPECS` todavía, y
  la razón ya no es de coordinación —la ola 4 está integrada— sino de diseño del
  gate: registrarlo exige una exención puntual a la regla «filas ⇒ ≥1 cita» para
  archivos derivados con `citations: []`, y esa exención se abre deliberadamente,
  no de paso en una integración. Hasta entonces el bake corre fuera del prebuild
  y el checker de MANIFEST no lo exige. La nota de seguimiento está en
  `docs/plataforma/colombia-contenido.md`.
- Mismo contrato de idempotencia que las ingestas: correr dos veces el mismo
  día deja el árbol byte a byte igual; cualquier re-ingesta o `--restamp` de
  una fuente fuerza la reescritura de su fila aquí.
### `global-initiatives.json`

- **No es un archivo del sismo colombiano.** Es el único archivo del carril real
  que no describe la emergencia: 13 iniciativas ajenas de transparencia en
  respuesta y reconstrucción (Ucrania, Türkiye, Chile, Ciudad de México, Nepal,
  Puerto Rico, Haití, BID, CoST, OCP, Person Finder/Ushahidi, Indonesia/Japón,
  PDNA), cada una con qué probó y a qué módulos de esta suite valida. Ninguna
  cifra de aquí puede sumarse, compararse ni promediarse con las de la
  emergencia: son resultados de otros países y otros años.
- **Lo no verificable se omitió, no se suavizó.** El dossier de origen marca
  explícitamente lo que no pudo re-verificar por consulta directa (totales de
  solicitudes de eRecovery, número exacto de unidades evaluadas en Türkiye,
  porcentaje final de cierre en Nepal y Chile, monto del contrato del caso
  UNGRD 2024, fecha de descontinuación de Person Finder, listas de membresía).
  **Nada de eso entró al archivo.** Si una cifra no está aquí, es porque su
  propia fuente no la sostiene, no porque falte espacio.
- **`years` tiene tres formas y solo tres.** «vigente» cuando la fuente no
  publica año de inicio (MapaInversiones, CoST y el PDNA no lo traen en el
  expediente de origen, e inventar un año redondo sería el mismo error que
  interpolar una serie); «AAAA–» cuando arrancó en un año conocido y sigue
  operando; «AAAA–AAAA» **solo** cuando terminó. Un rango cerrado afirma que
  algo acabó, así que las dos filas combinadas que siguen vivas —Person
  Finder/Ushahidi y InaRISK/Japón— llevan rango abierto: Person Finder quedó
  archivado y la serie japonesa corrió diez años, pero Ushahidi e InaRISK
  siguen operando y la fila no cerró con ellos.
- **Cada afirmación de una tarjeta la sostiene una cita de su propia fila.**
  Tres claims se retiraron por esta regla en vez de suavizarse: el balance
  humano de Türkiye 2023, el juicio de las evaluaciones independientes del 27F
  chileno y la extinción sin sucesor de la comisión interina de Haití. Los
  tres estaban en la narrativa del dossier de origen sin fuente en su lista de
  hechos, y ninguna de las citas de esas filas los carga. Se borraron.
- **Dos de las 26 fuentes se verificaron por consulta directa** en la sesión de
  investigación: la página de metodología de aseguramiento de CoST y la
  identidad de `recovery.pr.gov` como Portal de Transparencia de COR3. El resto
  son direcciones canónicas de los publicadores; cuatro citas registran además
  el resultado observado del intento (el portal de la CDMX rechazó la conexión;
  `dream.gov.ua` responde pero es una aplicación de JavaScript ilegible por
  máquina). Cada cita lo dice en su `note`.
- **El gate exige lo que la página promete**: cada fila lleva al menos una cita
  y al menos un módulo de la suite, **cada id de cita de la fila resuelve** en
  `citations-real.json` y está declarado en el arreglo `citations` del archivo,
  y los módulos declarados se validan contra `SUITE_MODULES`, que es la misma
  lista que renderiza la página. Un referente sin fuente es una anécdota; uno
  que no valida nada es decoración; uno con una cita mal escrita es un chip
  colgante, que es peor que ninguno porque parece verificado.
  Contar citas no es comprobarlas: la comprobación por fila se agregó después
  de que un id con una letra cambiada pasara el gate entero. La lista de
  módulos tampoco se re-escribe aquí, se deriva — una copia a mano ya se había
  quedado sin `albergues` y habría dejado pasar un cambio de nombre de ruta.

---

## Mapa de sustitución fixture → real

`useColombiaData` indexa por ruta, así que una superficie migra cambiando la ruta
que pide y nada más: la envoltura y la forma de fila son idénticas donde los dos
carriles se solapan. El mapa vive en código, en `FIXTURE_TO_REAL`
(`src/lib/colombia-real-data.ts`).

| Fixture | Real | Estado |
|---|---|---|
| `fixtures/situation-reports.json` | `real/situation-reports.json` | **Intercambiable.** Misma forma (`SituationReport`). El real trae 1 fila oficial en vez de 3; ver caveat arriba |
| `fixtures/affected-zones.json` | — | Sin equivalente real. `real/demographics.json` aporta el denominador por DIVIPOLA para enriquecerlas |
| `fixtures/reconstruction-projects.json` | — | Sin equivalente real. `real/procurement.json` es la contratación pública realmente publicada |
| `fixtures/fondo-ledger.json` | — | Sin equivalente real. El Fondo Milagro no tiene aún ledger público |
| `fixtures/households.json`, `missing-persons.json` | — | **Nunca tendrán equivalente real.** Son datos a nivel de persona y esta plataforma no ingesta PII |
| `fixtures/shelters.json`, `aid-shipments.json`, `collection-points.json` | — | Sin API pública conocida para la operación «Colombia Un Solo Corazón» |
| `fixtures/relief-programs.json`, `promises.json` | — | Seguimiento de compromisos; se actualizan a mano contra decretos |

Capas nuevas que las fixtures no tenían: `seismic-events.json`,
`demographics.json`, `health-facilities.json`, `schools.json`,
`procurement.json`, `sitreps.json`, `fiscal.json`, `satellite-damage.json`,
y la capa sísmica profunda (`seismic-catalog.json`, `shakemap-intensity.json`,
`shakemap-departments.json`, `pager-estimates.json`, `dyfi.json`).

---

## Cómo correr esto

```bash
bun run scripts/colombia/ingest-all.ts          # todo, en orden de dependencia
bun run scripts/colombia/ingest-seismic.ts      # o una fuente a la vez
bun run scripts/colombia/ingest-seismic-deep.ts # catálogo de réplicas + productos del evento
bun run scripts/colombia/bake-colombia-health.ts # el termómetro de frescura
bun run scripts/colombia/check-real-data.ts     # el gate
```

Banderas:

- `--refresh` — ignora la caché de respuestas crudas y vuelve a llamar a la API.
- `--restamp` — reescribe las marcas de tiempo aunque el contenido no haya
  cambiado, para dejar registro de una verificación.

**Las ingestas son idempotentes.** Un archivo se reescribe solo si sus *filas*
cambiaron: correr dos veces con datos idénticos deja el árbol byte a byte igual,
marca de tiempo incluida. Por eso cualquier diff en este directorio significa que
la fuente se movió de verdad, y vale la pena leerlo.

Las respuestas crudas se cachean en `scripts/colombia/.cache/` (gitignorado):
son reproducibles desde las APIs y es el único sitio por donde un payload
upstream sin revisar podría colarse al repositorio.

## Brechas conocidas

Declaradas en código, en `REAL_DATA_GAPS` (`src/lib/colombia-real-data.ts`), para
que una superficie que necesite una de ellas **muestre el hueco** en vez de un
sustituto:

1. Población total municipal del DANE — solo en descarga, no por API.
2. Catálogo sísmico nacional del SGC — endpoints no resolvieron.
3. Feed de reportes de ReliefWeb — requiere `appname` aprobado por OCHA.
4. Boletín de afectación de la UNGRD como fuente legible por máquina.
