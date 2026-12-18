/**
 * OpenAI-compatible Worldbuilding, Reference Breakdown, Character Profile, Outfit Plan,
 * and Environment Coverage generators.
 */

import { llmRouter } from '../llm';
import type { ScriptAnalysisResult } from '../types';
import type { WorldbuildingAiDraft } from './worldbuildingAutoFill';

export type SceneWallChunkAnalysisResult = {
  characters: Array<{ name: string; description?: string; role?: string }>;
  locations: Array<{ name: string; description?: string }>;
  props: Array<{ name: string; description?: string }>;
  scenes: Array<{ sceneNumber?: number; slugline: string; summary?: string }>;
};

export const generateWorldbuildingFromScript = async (script: string): Promise<WorldbuildingAiDraft> => {
  const res = await llmRouter.generateStructured<WorldbuildingAiDraft>({
    slot: 'planner',
    taskLabel: 'generate-worldbuilding-from-script',
    schemaName: 'WorldbuildingDraft',
    schema: {
      type: 'object',
      properties: {
        overview: { type: 'string' },
        eraAndTech: { type: 'string' },
        rules: { type: 'array', items: { type: 'string' } },
        places: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name'] } },
        factions: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name'] } },
        visualMotifs: { type: 'array', items: { type: 'string' } },
      },
      required: ['overview'],
    },
    systemPrompt: 'Extract grounded worldbuilding notes strictly supported by the screenplay. Return JSON only.',
    userPrompt: `Screenplay:\n${script.slice(0, 24_000)}`,
    temperature: 0.35,
    maxTokens: 3000,
  });
  return res.data;
};

export const analyzeScriptForReferences = async (script: string): Promise<ScriptAnalysisResult> => {
  const res = await llmRouter.generateStructured<ScriptAnalysisResult>({
    slot: 'planner',
    taskLabel: 'analyze-script-references',
    schemaName: 'ScriptAnalysisResult',
    schema: {
      type: 'object',
      properties: {
        characters: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, role: { type: 'string' } }, required: ['name'] } },
        environments: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name'] } },
        props: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name'] } },
        visualStyle: { type: 'string' },
      },
      required: ['characters', 'environments', 'props'],
    },
    systemPrompt: 'Extract unique characters, environments, and key story props from the screenplay without duplicating aliases.',
    userPrompt: `Screenplay:\n${script.slice(0, 28_000)}`,
    temperature: 0.25,
    maxTokens: 4000,
  });
  return res.data;
};

export const analyzeScriptForSceneWallChunk = async (
  scriptChunk: string,
): Promise<SceneWallChunkAnalysisResult> => {
  const res = await llmRouter.generateStructured<SceneWallChunkAnalysisResult>({
    slot: 'fast',
    taskLabel: 'scene-wall-chunk-analysis',
    schemaName: 'SceneWallChunkAnalysis',
    schema: {
      type: 'object',
      properties: {
        characters: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, role: { type: 'string' } }, required: ['name'] } },
        locations: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name'] } },
        props: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name'] } },
        scenes: { type: 'array', items: { type: 'object', properties: { sceneNumber: { type: 'integer' }, slugline: { type: 'string' }, summary: { type: 'string' } }, required: ['slugline'] } },
      },
      required: ['characters', 'locations', 'props', 'scenes'],
    },
    systemPrompt: 'Extract characters, locations, props, and scene summaries from this screenplay chunk. Return JSON only.',
    userPrompt: scriptChunk,
    temperature: 0.2,
    maxTokens: 3000,
  });
  return res.data;
};

export const generateReferenceDetails = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'planner',
    taskLabel: 'generate-reference-details',
    schemaName: 'ReferenceDetails',
    schema: {
      type: 'object',
      properties: {
        description: { type: 'string' },
        prompt: { type: 'string' },
        notes: { type: 'string' },
      },
      required: ['description'],
    },
    systemPrompt: 'Create grounded visual reference details (physical traits, materials, wardrobe, lighting cues) ready for consistent image generation.',
    userPrompt: JSON.stringify(args),
    temperature: 0.4,
    maxTokens: 1600,
  });
  return res.data;
};

export const generateCharacterProfile = async (payload: any): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'planner',
    taskLabel: 'generate-character-profile',
    schemaName: 'CharacterProfile',
    schema: {
      type: 'object',
      properties: {
        description: { type: 'string' },
        backstory: { type: 'string' },
        appearance: { type: 'string' },
        voiceDescription: { type: 'string' },
        prompt: { type: 'string' },
      },
      required: ['description'],
    },
    systemPrompt: 'Design a cohesive, non-stereotyped character profile grounded in the story context.',
    userPrompt: JSON.stringify(payload),
    temperature: 0.5,
    maxTokens: 2000,
  });
  return res.data;
};

export const generateCharacterOutfitPlan = async (payload: any): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'planner',
    taskLabel: 'generate-character-outfit-plan',
    schemaName: 'CharacterOutfitPlan',
    schema: {
      type: 'object',
      properties: {
        outfits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              description: { type: 'string' },
              scenes: { type: 'array', items: { type: 'string' } },
              pieces: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name'] } },
            },
            required: ['name', 'description'],
          },
        },
      },
      required: ['outfits'],
    },
    systemPrompt: 'Plan grounded, story-motivated character outfits and wardrobe continuity.',
    userPrompt: JSON.stringify(payload),
    temperature: 0.4,
    maxTokens: 2500,
  });
  return res.data;
};

export const generateEnvironmentCoveragePlan = async (payload: any): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'planner',
    taskLabel: 'generate-environment-coverage-plan',
    schemaName: 'EnvironmentCoveragePlan',
    schema: {
      type: 'object',
      properties: {
        angles: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              description: { type: 'string' },
              prompt: { type: 'string' },
            },
            required: ['label', 'description'],
          },
        },
      },
      required: ['angles'],
    },
    systemPrompt: 'Plan consistent architectural/location reference angles preserving geometry, lighting, and fixed landmarks.',
    userPrompt: JSON.stringify(payload),
    temperature: 0.35,
    maxTokens: 2000,
  });
  return res.data;
};
