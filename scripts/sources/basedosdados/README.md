# Base dos Dados — integración (municipio + UF, Brasil)

[Base dos Dados](https://basedosdados.org) es una organización brasileña sin
fines de lucro que republica datos públicos del Estado brasileño estandarizados
sobre el **código municipal de IBGE de 7 dígitos**, de modo que tablas de
agencias distintas se pueden unir entre sí.

Es un **espejo, no un productor**. Cada cifra que Futuros toma de aquí la midió
IBGE, INEP, el Ministério da Saúde (SIM) o el Tesouro Nacional (SICONFI). Por eso
toda cita lleva **dos enlaces**: la página de la tabla en BD (lo que realmente se
descargó) y el registro de la agencia que la produjo.

**Por qué existe esta integración.** La capa subnacional brasileña de la
plataforma se detenía en UF — 27 unidades, vía IBGE/SIDRA
(`scripts/bake-adm1-ibge.ts`). Un gabinete municipal pregunta por *su* municipio y
un asignador que evalúa un estado pregunta qué municipios se mueven dentro de él.
BD es la única superficie sin credenciales que lleva los mismos conceptos a
**5.570 municipios**.

## Las tres vías de acceso, y cuál usamos

| Vía | Credenciales | Uso en Futuros |
|---|---|---|
| `one-click-download` (objetos GCS públicos) | **ninguna** | **Todo lo que se hornea.** `storage.ts` |
| GraphQL de metadatos (`backend.basedosdados.org/api/v1/graphql`) | **ninguna** | Verificación previa: ¿existe la tabla, sigue abierta? `graphql.ts` |
| BigQuery (`basedosdados.*`) | **proyecto GCP de facturación** | Opcional, **desactivada**. `bigquery.ts` |

La descarga y el listado del bucket responden de forma anónima (verificado en
vivo el 2026-09-04). No hay clave, ni cuenta de servicio, ni el paquete Python
`basedosdados` en ningún camino que el build recorra.

## Cómo volver a jalar los datos

```bash
bun run ingest:basedosdados            # descarga, valida y reescribe la tienda
bun run check:basedosdados             # verifica procedencia y citas
bun run refresh:basedosdados           # las dos anteriores, en orden
bun run ingest:basedosdados --dry-run  # todo el trabajo, sin escribir un byte
bun run ingest:basedosdados --only=ibge-pib-municipio,inep-ideb-uf
```

Salida: `public/data/basedosdados/` (`_index.json`, `citations.json`,
`municipio/panel.json`, `uf/panel.json`, `directory/municipio.json`). Las mismas
citas se fusionan **por id** en `public/data/citations.json`, nunca reescribiendo
el arreglo completo.

Cadencia sugerida: **trimestral**. Los espejos de BD siguen el calendario de su
agencia (PIB municipal anual, IDEB bienal, SIM anual, SICONFI anual), así que
correrlo más seguido casi siempre reescribe los mismos números.

## Lo que el script se niega a hacer

- **No imputa.** Si BD retira una tabla o la mueve a BD Pro (`isClosed`), la
  rebanada se **omite** con nota en `_index.json` → `skipped`. No se recicla una
  copia vieja.
- **No escribe una cosecha parcial.** Menos filas que el piso fijado en
  `catalog.ts` aborta *antes* de tocar el disco.
- **No adivina un cambio de esquema.** Si faltan columnas del contrato, el script
  falla y pide re-fijar el spec; no busca cuál columna sustituyó a cuál.
- **No mezcla vintages.** Cada indicador conserva su año: PIB 2021, IDEB 2023,
  SIM 2019. Un «último dato» combinado sería falso.
- **No publica una columna vacía.** Una columna nula en *todas* las filas aborta
  la corrida: es un bug del selector disfrazado de hueco de datos. (Pasó de
  verdad — ver abajo.)
- **No cobra.** Nada consulta BigQuery sin `GCP_PROJECT_ID` **y** un token.

## Lo que sigue bloqueado sin GCP

BD publica algunas tablas **solo** por BigQuery: no existe objeto de descarga
abierta (verificado listando el prefijo del bucket). Quedan documentadas en
`_index.json` → `blocked`, cada una con el SQL que las probaría, y **sin
hornear**:

| Tabla | Filas aprox. | Qué desbloquearía |
|---|---|---|
| `br_me_siconfi.municipio_receitas_orcamentarias` | ~20 M | Capacidad fiscal a grano **municipal** |
| `br_me_siconfi.municipio_despesas_funcao` | ~22 M | Gasto municipal en salud / educación / seguridad |
| `br_inep_censo_escolar.escola` | ~3 M | Censo Escolar por escuela (matrícula, infraestructura) |
| `br_ms_cnes.estabelecimento` | ~5 M | CNES: capacidad instalada de salud, camas |

Para habilitarlas:

```bash
export GCP_PROJECT_ID=<proyecto-que-paga>     # o BASEDOSDADOS_BILLING_PROJECT
export GCP_ACCESS_TOKEN=$(gcloud auth print-access-token)
```

BigQuery cobra los bytes escaneados **al proyecto que llama**, no a BD. Por eso
`bigquery.ts` solo emite **agregados** (una fila por municipio-año), siempre fija
`maximumBytesBilled`, y `runAggregateQuery()` lanza `BigQueryUnconfiguredError`
en vez de devolver vacío en silencio. Ninguna corrida programada puede empezar a
gastar por accidente.

## Un defecto real que estas reglas atraparon

La primera versión seleccionaba el ingreso estatal de SICONFI por **etiqueta**
(`conta = 'Receitas Orçamentárias'`). Esa línea **no existe** en la etapa
«Receitas Brutas Realizadas»: el plan de cuentas de SICONFI renombra rubros entre
años. El resultado fue una columna de 27 nulos que parecía un hueco de datos y
no lo era. Ahora se selecciona por **código de portaria** (`1.0.0.0.00.0.0`
Receitas Correntes + `2.0.0.0.00.0.0` Receitas de Capital, excluyendo las
intraorçamentárias para no duplicar), y la regla «ninguna columna declarada puede
venir vacía» es un gate — en el ingest y en `check-basedosdados.ts`.

## Archivos

| Archivo | Qué hace |
|---|---|
| `catalog.ts` | Las tablas fijadas: node ids, contrato de columnas, productor, enlace de origen |
| `storage.ts` | La vía sin credenciales: listado del bucket, descarga, gunzip, CSV RFC4180 |
| `graphql.ts` | Metadatos públicos: buscar datasets, verificar que una tabla siga abierta |
| `bigquery.ts` | La vía opcional con GCP: constructores de SQL puros + ejecución con guarda |
| `types.ts` | Formas compartidas |
| `__fixtures__/` | Grabaciones verbatim del 2026-09-04 — los tests no tocan la red |

Consumidores: `scripts/ingest-basedosdados.ts` (escribe la tienda) y
`scripts/check-basedosdados.ts` (la vigila, y corre en `prebuild`).
