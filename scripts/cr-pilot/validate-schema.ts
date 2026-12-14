/**
 * Validador mínimo de JSON Schema — solo el subconjunto que usa la plantilla
 * de cooperativa (`public/data/cr-pilot/coop-template/schema.json`).
 *
 * Por qué esto y no ajv: el repo no tiene validador de esquemas entre sus 25
 * dependencias, y añadir uno para verificar dos fixtures es peso que después
 * hay que mantener. Esto cubre lo que el esquema realmente usa y falla ruidoso
 * si aparece una palabra clave que no soporta — así nadie asume cobertura que
 * no existe.
 *
 * Soportado: type (incl. uniones con "null"), required, additionalProperties,
 * properties, items, enum, minimum, pattern, format:"date".
 * NO soportado (y por eso rechazado explícitamente si aparece): allOf, anyOf,
 * oneOf, $ref, patternProperties, dependencies, if/then.
 */

const UNSUPPORTED = ["allOf", "anyOf", "oneOf", "$ref", "patternProperties", "dependencies", "if"];

export interface SchemaError {
  path: string;
  message: string;
}

type Json = Record<string, unknown>;

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (Number.isInteger(v)) return "integer";
  return typeof v;
}

/** `integer` satisface `number`; el resto es igualdad estricta de tipo. */
function matchesType(v: unknown, want: string): boolean {
  const t = typeOf(v);
  if (want === "number") return t === "number" || t === "integer";
  return t === want;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateAgainstSchema(data: unknown, schema: Json, path = "$"): SchemaError[] {
  const errors: SchemaError[] = [];
  const err = (message: string, at = path) => errors.push({ path: at, message });

  for (const kw of UNSUPPORTED) {
    if (kw in schema) {
      err(`el validador mínimo no soporta "${kw}" — usar ajv o extender validate-schema.ts`);
      return errors;
    }
  }

  if (schema.type !== undefined) {
    const want = Array.isArray(schema.type) ? (schema.type as string[]) : [schema.type as string];
    if (!want.some((t) => matchesType(data, t))) {
      err(`tipo ${typeOf(data)}, se esperaba ${want.join(" | ")}`);
      return errors; // sin el tipo correcto, el resto de comprobaciones es ruido
    }
  }

  if (data === null) return errors;

  if (Array.isArray(schema.enum) && !schema.enum.includes(data as never)) {
    err(`valor ${JSON.stringify(data)} fuera de enum ${JSON.stringify(schema.enum)}`);
  }

  if (typeof data === "number" && typeof schema.minimum === "number" && data < schema.minimum) {
    err(`${data} < minimum ${schema.minimum}`);
  }

  if (typeof data === "string") {
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern).test(data)) {
      err(`"${data}" no cumple pattern ${schema.pattern}`);
    }
    if (schema.format === "date" && data !== "" && !DATE.test(data)) {
      err(`"${data}" no es una fecha ISO (YYYY-MM-DD)`);
    }
  }

  if (Array.isArray(data) && schema.items) {
    data.forEach((item, i) =>
      errors.push(...validateAgainstSchema(item, schema.items as Json, `${path}[${i}]`)),
    );
  }

  if (typeOf(data) === "object") {
    const obj = data as Json;
    const props = (schema.properties as Record<string, Json>) ?? {};

    for (const req of (schema.required as string[]) ?? []) {
      if (!(req in obj)) err(`falta la propiedad requerida "${req}"`);
    }

    if (schema.additionalProperties === false) {
      for (const k of Object.keys(obj)) {
        // Las claves `_readme_es` documentan el fixture para quien lo abre a
        // mano; se toleran a propósito y no forman parte del contrato.
        if (!(k in props) && !k.startsWith("_")) err(`propiedad no permitida "${k}"`);
      }
    }

    for (const [k, sub] of Object.entries(props)) {
      if (k in obj) errors.push(...validateAgainstSchema(obj[k], sub, `${path}.${k}`));
    }
  }

  return errors;
}
