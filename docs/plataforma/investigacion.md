# Investigación — evidencia académica para scores

La ruta **`/investigacion/biblioteca`** publica papers país × eje que sintetizan literatura revisada por pares y evidencia cuasi-experimental sobre **cómo mover** los scores compuestos Futuros (0–100).

La raíz `/investigacion` es la página de invitación al Futuros Institute; las URLs antiguas redirigen a la biblioteca.

Los informes largos del programa (`research/**`, `outputs/briefings`) viven en **[`/biblioteca`](./biblioteca)**.


## Qué contiene cada paper

- Diagnóstico de restricciones vinculantes del eje en el país
- Citas académicas/multilaterales (con `VERIFY-DOI` / `ASSUMPTION` cuando corresponde)
- Palancas accionables con grado de evidencia A/B/C
- Enganches a pilotos / Anillo 0 / Fideicomiso de Datos

## Origen de los datos

Contenido hand-authored en `public/investigacion/` (no es bake de `public/data/**`). Índice regenerable con:

```bash
python3 scripts/rebuild-investigacion-index.py
```

## Harness

La ola autónoma vive en el repo padre Futuros: skill `futuros-academic-evidence`, cola `state/academic-evidence/queue.md`, campaña 12h en `state/academic-evidence/campaign.json`.
