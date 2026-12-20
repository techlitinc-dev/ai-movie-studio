/**
 * JSON Schema types and compatibility helpers for OpenAI-compatible tool and structured calls.
 * Pure, dependency-free, safe in Node and browser.
 */

export const Type = {
  OBJECT: 'object',
  ARRAY: 'array',
  STRING: 'string',
  NUMBER: 'number',
  INTEGER: 'integer',
  BOOLEAN: 'boolean',
  NULL: 'null',
} as const;

export type SchemaTypeName = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';

export interface JsonSchema {
  type?: SchemaTypeName | SchemaTypeName[] | string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema | JsonSchema[];
  enum?: unknown[];
  const?: unknown;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minProperties?: number;
  additionalProperties?: boolean | JsonSchema;
  nullable?: boolean;
  default?: unknown;
  propertyOrdering?: string[];
  example?: unknown;
  title?: string;
}

export interface ToolDeclaration {
  name: string;
  description?: string;
  parameters?: JsonSchema | Record<string, unknown>;
  parametersJsonSchema?: JsonSchema | Record<string, unknown>;
}

/** Drop-in alias for tool declarations across workspaces and agents. */
export type FunctionDeclaration = ToolDeclaration;

const LEGACY_TYPE_MAP: Record<string, SchemaTypeName> = {
  OBJECT: 'object',
  ARRAY: 'array',
  STRING: 'string',
  NUMBER: 'number',
  INTEGER: 'integer',
  BOOLEAN: 'boolean',
  NULL: 'null',
  object: 'object',
  array: 'array',
  string: 'string',
  number: 'number',
  integer: 'integer',
  boolean: 'boolean',
  null: 'null',
};

const normalizeTypeValue = (raw: unknown): SchemaTypeName | SchemaTypeName[] | undefined => {
  if (typeof raw === 'string') {
    const mapped = LEGACY_TYPE_MAP[raw] ?? LEGACY_TYPE_MAP[raw.toUpperCase()];
    return mapped ?? (raw.toLowerCase() as SchemaTypeName);
  }
  if (Array.isArray(raw)) {
    const out: SchemaTypeName[] = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        const mapped = LEGACY_TYPE_MAP[item] ?? LEGACY_TYPE_MAP[item.toUpperCase()];
        if (mapped && !out.includes(mapped)) out.push(mapped);
      }
    }
    return out.length > 0 ? out : undefined;
  }
  return undefined;
};

/**
 * Converts legacy Gemini-style Type schemas (uppercase OBJECT, nullable, propertyOrdering)
 * or plain JSON Schema objects into clean JSON Schema draft-07 subset objects.
 */
export const toJsonSchema = (input: unknown): JsonSchema => {
  if (!input || typeof input !== 'object') {
    return { type: 'object', properties: {} };
  }
  const src = input as Record<string, unknown>;
  const out: JsonSchema = {};
  const isNullable = src.nullable === true;

  for (const key of Object.keys(src)) {
    if (key === 'propertyOrdering' || key === 'example' || key === 'nullable') continue;
    const value = src[key];
    if (value === undefined) continue;

    if (key === 'type') {
      const normalized = normalizeTypeValue(value);
      if (normalized) {
        if (isNullable) {
          if (Array.isArray(normalized)) {
            out.type = normalized.includes('null') ? normalized : [...normalized, 'null'];
          } else {
            out.type = normalized === 'null' ? 'null' : [normalized, 'null'];
          }
        } else {
          out.type = normalized;
        }
      }
      continue;
    }

    if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const props: Record<string, JsonSchema> = {};
      for (const propKey of Object.keys(value as Record<string, unknown>)) {
        props[propKey] = toJsonSchema((value as Record<string, unknown>)[propKey]);
      }
      out.properties = props;
      continue;
    }

    if (key === 'items') {
      if (Array.isArray(value)) {
        out.items = value.map((item) => toJsonSchema(item));
      } else if (value && typeof value === 'object') {
        out.items = toJsonSchema(value);
      }
      continue;
    }

    if (key === 'anyOf' || key === 'oneOf' || key === 'allOf') {
      if (Array.isArray(value)) {
        const mapped = value.map((item) => toJsonSchema(item));
        if (key === 'anyOf' && isNullable && !mapped.some((m) => m.type === 'null')) {
          mapped.push({ type: 'null' });
        }
        out[key] = mapped;
      }
      continue;
    }

    if (key === 'additionalProperties') {
      if (typeof value === 'boolean') {
        out.additionalProperties = value;
      } else if (value && typeof value === 'object') {
        out.additionalProperties = toJsonSchema(value);
      }
      continue;
    }

    (out as Record<string, unknown>)[key] = value;
  }

  if (isNullable && !out.type && !out.anyOf) {
    if (out.oneOf) {
      out.anyOf = [...out.oneOf, { type: 'null' }];
      delete out.oneOf;
    } else {
      out.type = ['object', 'null'];
    }
  } else if (isNullable && out.anyOf && !out.anyOf.some((m) => m.type === 'null')) {
    out.anyOf = [...out.anyOf, { type: 'null' }];
  }

  return out;
};

const makeNullable = (schema: JsonSchema): JsonSchema => {
  if (schema.type === 'null') return schema;
  if (Array.isArray(schema.type)) {
    return schema.type.includes('null') ? schema : { ...schema, type: [...schema.type, 'null'] };
  }
  if (schema.anyOf) {
    return schema.anyOf.some((branch) => branch.type === 'null')
      ? schema
      : { ...schema, anyOf: [...schema.anyOf, { type: 'null' }] };
  }
  if (schema.oneOf) {
    const rest = { ...schema };
    delete rest.oneOf;
    return { ...rest, anyOf: [...schema.oneOf, { type: 'null' }] };
  }
  if (typeof schema.type === 'string' && !schema.enum) {
    return { ...schema, type: [schema.type as SchemaTypeName, 'null'] };
  }
  return { anyOf: [schema, { type: 'null' }] };
};

/**
 * Converts a JSON Schema into OpenAI `strict: true` json_schema format:
 * - Every object gets `additionalProperties: false`
 * - Every property key appears in `required`
 * - Previously optional properties become nullable unions
 */
export const toOpenAiStrictSchema = (input: JsonSchema): JsonSchema => {
  const base = toJsonSchema(input);
  const out: JsonSchema = { ...base };

  const isObj =
    out.type === 'object' ||
    (Array.isArray(out.type) && out.type.includes('object')) ||
    Boolean(out.properties);

  if (out.properties) {
    const originalRequired = new Set(Array.isArray(base.required) ? base.required : []);
    const nextProps: Record<string, JsonSchema> = {};
    const allKeys = Object.keys(out.properties);
    for (const key of allKeys) {
      const converted = toOpenAiStrictSchema(out.properties[key]);
      nextProps[key] = originalRequired.has(key) ? converted : makeNullable(converted);
    }
    out.properties = nextProps;
    out.required = allKeys;
    out.additionalProperties = false;
  } else if (isObj && out.additionalProperties === undefined) {
    out.additionalProperties = false;
  }

  if (out.items) {
    out.items = Array.isArray(out.items)
      ? out.items.map((item) => toOpenAiStrictSchema(item))
      : toOpenAiStrictSchema(out.items);
  }
  if (out.anyOf) out.anyOf = out.anyOf.map((branch) => toOpenAiStrictSchema(branch));
  if (out.oneOf) out.oneOf = out.oneOf.map((branch) => toOpenAiStrictSchema(branch));
  if (out.allOf) out.allOf = out.allOf.map((branch) => toOpenAiStrictSchema(branch));

  return out;
};

/** Sanitizes schema name to match OpenAI's `[a-zA-Z0-9_-]{1,64}` constraint. */
export const sanitizeSchemaName = (name: string): string => {
  const cleaned = String(name || 'StructuredOutput')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 64);
  return cleaned || 'StructuredOutput';
};
