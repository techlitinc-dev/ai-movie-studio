/**
 * Dependency-free JSON Schema (draft-07 subset) validator returning flat JSON-path issues.
 * Used by structured.ts and tool argument checks without adding ajv or zod.
 */

import type { JsonSchema } from './schema';
import type { ValidationIssue } from './types';

const MAX_ISSUES = 25;

const getJsonType = (value: unknown): string => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
};

const matchesSingleType = (value: unknown, expected: string): boolean => {
  const actual = getJsonType(value);
  if (expected === 'null') return value === null;
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (expected === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (expected === 'number') return typeof value === 'number' && Number.isFinite(value);
  return actual === expected;
};

const deepEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, idx) => deepEqual(item, b[idx]));
  }
  if (typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const aKeys = Object.keys(a as Record<string, unknown>);
    const bKeys = Object.keys(b as Record<string, unknown>);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    );
  }
  return false;
};

const formatChildPath = (base: string, key: string): string => {
  if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key)) return `${base}.${key}`;
  return `${base}[${JSON.stringify(key)}]`;
};

const validateNode = (value: unknown, schema: JsonSchema, path: string, issues: ValidationIssue[]): void => {
  if (issues.length >= MAX_ISSUES || !schema || typeof schema !== 'object') return;

  if (schema.const !== undefined && !deepEqual(value, schema.const)) {
    issues.push({
      path,
      keyword: 'const',
      message: `Expected constant value ${JSON.stringify(schema.const)}.`,
      expected: schema.const,
      actualType: getJsonType(value),
    });
    return;
  }

  if (Array.isArray(schema.enum)) {
    if (!schema.enum.some((entry) => deepEqual(value, entry))) {
      issues.push({
        path,
        keyword: 'enum',
        message: `Value must be one of ${JSON.stringify(schema.enum)}.`,
        expected: schema.enum,
        actualType: getJsonType(value),
      });
      return;
    }
  }

  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    const matched = schema.anyOf.some((branch) => {
      const branchIssues: ValidationIssue[] = [];
      validateNode(value, branch, path, branchIssues);
      return branchIssues.length === 0;
    });
    if (!matched) {
      issues.push({
        path,
        keyword: 'anyOf',
        message: 'Value does not match any allowed schema variant.',
        actualType: getJsonType(value),
      });
    }
    return;
  }

  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    let matches = 0;
    for (const branch of schema.oneOf) {
      const branchIssues: ValidationIssue[] = [];
      validateNode(value, branch, path, branchIssues);
      if (branchIssues.length === 0) matches += 1;
    }
    if (matches !== 1) {
      issues.push({
        path,
        keyword: 'oneOf',
        message: matches === 0 ? 'Value matches none of the oneOf schemas.' : `Value matches ${matches} oneOf schemas; expected exactly 1.`,
        actualType: getJsonType(value),
      });
    }
    return;
  }

  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    for (const branch of schema.allOf) {
      validateNode(value, branch, path, issues);
      if (issues.length >= MAX_ISSUES) return;
    }
  }

  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [String(schema.type)];
    const validType = allowed.some((t) => matchesSingleType(value, t.toLowerCase()));
    if (!validType) {
      issues.push({
        path,
        keyword: 'type',
        message: `Expected ${allowed.join(' | ')}, got ${getJsonType(value)}.`,
        expected: schema.type,
        actualType: getJsonType(value),
      });
      return;
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      issues.push({ path, keyword: 'minLength', message: `String length ${value.length} is less than minimum ${schema.minLength}.` });
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      issues.push({ path, keyword: 'maxLength', message: `String length ${value.length} exceeds maximum ${schema.maxLength}.` });
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(value)) {
          issues.push({ path, keyword: 'pattern', message: `String does not match pattern ${schema.pattern}.` });
        }
      } catch {
        /* ignore invalid regex in schema */
      }
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      issues.push({ path, keyword: 'minimum', message: `Number ${value} is less than minimum ${schema.minimum}.` });
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      issues.push({ path, keyword: 'maximum', message: `Number ${value} exceeds maximum ${schema.maximum}.` });
    }
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
      issues.push({ path, keyword: 'exclusiveMinimum', message: `Number ${value} must be greater than ${schema.exclusiveMinimum}.` });
    }
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) {
      issues.push({ path, keyword: 'exclusiveMaximum', message: `Number ${value} must be less than ${schema.exclusiveMaximum}.` });
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      issues.push({ path, keyword: 'minItems', message: `Array has ${value.length} items; minimum is ${schema.minItems}.` });
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      issues.push({ path, keyword: 'maxItems', message: `Array has ${value.length} items; maximum is ${schema.maxItems}.` });
    }
    if (schema.uniqueItems) {
      const seen = new Set<string>();
      for (let i = 0; i < value.length; i += 1) {
        const key = JSON.stringify(value[i]);
        if (seen.has(key)) {
          issues.push({ path: `${path}[${i}]`, keyword: 'uniqueItems', message: 'Array items must be unique.' });
          break;
        }
        seen.add(key);
      }
    }
    if (schema.items) {
      if (Array.isArray(schema.items)) {
        for (let i = 0; i < schema.items.length && i < value.length; i += 1) {
          validateNode(value[i], schema.items[i], `${path}[${i}]`, issues);
        }
      } else {
        for (let i = 0; i < value.length; i += 1) {
          validateNode(value[i], schema.items, `${path}[${i}]`, issues);
          if (issues.length >= MAX_ISSUES) break;
        }
      }
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (typeof schema.minProperties === 'number' && keys.length < schema.minProperties) {
      issues.push({ path, keyword: 'minProperties', message: `Object has ${keys.length} properties; minimum is ${schema.minProperties}.` });
    }
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(obj, reqKey) || obj[reqKey] === undefined) {
          issues.push({
            path: formatChildPath(path, reqKey),
            keyword: 'required',
            message: `Missing required property "${reqKey}".`,
          });
          if (issues.length >= MAX_ISSUES) return;
        }
      }
    }
    if (schema.properties) {
      for (const [propKey, propSchema] of Object.entries(schema.properties)) {
        if (Object.prototype.hasOwnProperty.call(obj, propKey) && obj[propKey] !== undefined) {
          validateNode(obj[propKey], propSchema, formatChildPath(path, propKey), issues);
          if (issues.length >= MAX_ISSUES) return;
        }
      }
    }
    if (schema.additionalProperties === false && schema.properties) {
      const unknownKeys = keys.filter((k) => !Object.prototype.hasOwnProperty.call(schema.properties!, k));
      if (unknownKeys.length > 0) {
        issues.push({
          path,
          keyword: 'additionalProperties',
          message: `Unexpected additional properties: ${unknownKeys.join(', ')}.`,
          expected: Object.keys(schema.properties),
        });
      }
    } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
      for (const key of keys) {
        if (schema.properties && Object.prototype.hasOwnProperty.call(schema.properties, key)) continue;
        validateNode(obj[key], schema.additionalProperties, formatChildPath(path, key), issues);
        if (issues.length >= MAX_ISSUES) return;
      }
    }
  }
};

export const validateAgainstSchema = (value: unknown, schema: JsonSchema): ValidationIssue[] => {
  const issues: ValidationIssue[] = [];
  validateNode(value, schema, '$', issues);
  return issues.sort((a, b) => a.path.localeCompare(b.path)).slice(0, MAX_ISSUES);
};
