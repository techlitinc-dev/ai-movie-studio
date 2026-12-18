/**
 * Tool declaration mapping (ToolDeclaration -> OpenAI ToolDefinition) and result budgeting.
 */

import { toJsonSchema, type ToolDeclaration } from './schema';
import type { ToolDefinition } from './types';

export type { ToolDeclaration, FunctionDeclaration } from './schema';

export const toOpenAiTools = (declarations: ToolDeclaration[]): ToolDefinition[] => {
  const seen = new Set<string>();
  const out: ToolDefinition[] = [];

  for (const decl of declarations) {
    const name = String(decl.name || '').trim();
    if (!name) continue;
    if (seen.has(name)) {
      throw new Error(`Duplicate tool declaration name: "${name}"`);
    }
    seen.add(name);
    const rawParams = decl.parametersJsonSchema ?? decl.parameters;
    const parameters = rawParams ? toJsonSchema(rawParams) : { type: 'object', properties: {} };
    if (!parameters.type) {
      parameters.type = 'object';
    }
    out.push({
      type: 'function',
      function: {
        name,
        description: decl.description || name,
        parameters,
      },
    });
  }
  return out;
};

export const DEFAULT_MAX_TOOL_RESULT_CHARS = 24_000;

/**
 * Serializes and bounds tool outputs so one huge read cannot blow a 32k context window.
 */
export const boundToolResult = (
  result: unknown,
  maxChars: number = DEFAULT_MAX_TOOL_RESULT_CHARS,
): string => {
  const serialized = typeof result === 'string' ? result : JSON.stringify(result);
  if (serialized.length <= maxChars) return serialized;

  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const record = result as Record<string, unknown>;
    const truncated: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (Array.isArray(v) && v.length > 5) {
        const half = Math.max(2, Math.floor(v.length / 2));
        truncated[k] = v.slice(0, half);
        truncated[`${k}_truncated`] = {
          truncated: true,
          shownItems: half,
          totalItems: v.length,
          hint: 'Request smaller page/range with specific IDs.',
        };
      } else {
        truncated[k] = v;
      }
    }
    const candidate = JSON.stringify(truncated);
    if (candidate.length <= maxChars) return candidate;
  }

  const slice = serialized.slice(0, maxChars - 120);
  const lastNewline = slice.lastIndexOf('\n');
  const cut = lastNewline > maxChars * 0.6 ? slice.slice(0, lastNewline) : slice;
  return `${cut}\n...[truncated ${serialized.length} chars — request a specific scene or section]`;
};
