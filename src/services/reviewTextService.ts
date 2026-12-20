/**
 * OpenAI-compatible review, continuity, moodboard match, neurocinematics, and Set Design copilot services.
 */

import { llmRouter, type ContentPart } from '../llm';

export type SetDesignCopilotAction = {
  type: string;
  target?: string;
  params?: Record<string, unknown>;
  explanation?: string;
};

const toImagePart = (img: { base64: string; mimeType: string }, detail: 'auto' | 'low' | 'high' = 'auto'): ContentPart => ({
  type: 'image_url',
  image_url: {
    url: img.base64.startsWith('data:') ? img.base64 : `data:${img.mimeType || 'image/png'};base64,${img.base64}`,
    detail,
  },
});

export const matchConceptReferencesForShots = async (
  payload: any,
): Promise<{
  shots: Array<{
    shot: number;
    shotId?: string;
    characterIds: string[];
    productIds: string[];
    propIds: string[];
    environmentId: string;
    referenceIds?: string[];
    reason?: string;
  }>;
}> => {
  const res = await llmRouter.generateStructured<{
    shots: Array<{
      shot: number;
      shotId?: string;
      characterIds?: string[];
      productIds?: string[];
      propIds?: string[];
      environmentId?: string;
      referenceIds?: string[];
      reason?: string;
    }>;
  }>({
    slot: 'fast',
    taskLabel: 'match-concept-refs-shots',
    schemaName: 'MatchedConceptRefs',
    schema: {
      type: 'object',
      properties: {
        shots: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              shot: { type: 'integer' },
              shotId: { type: 'string' },
              characterIds: { type: 'array', items: { type: 'string' } },
              productIds: { type: 'array', items: { type: 'string' } },
              propIds: { type: 'array', items: { type: 'string' } },
              environmentId: { type: 'string' },
              referenceIds: { type: 'array', items: { type: 'string' } },
              reason: { type: 'string' },
            },
            required: ['shot'],
          },
        },
      },
      required: ['shots'],
    },
    systemPrompt: 'Match each shot to the most relevant character, environment, and prop reference IDs.',
    userPrompt: JSON.stringify(payload),
    temperature: 0.15,
    maxTokens: 2500,
  });
  return {
    shots: (res.data.shots ?? []).map((entry) => ({
      ...entry,
      characterIds: entry.characterIds ?? [],
      productIds: entry.productIds ?? [],
      propIds: entry.propIds ?? [],
      environmentId: entry.environmentId ?? '',
    })),
  };
};

export const matchMoodboardImageToConcept = async (payload: any): Promise<any> => {
  const content: ContentPart[] = [{ type: 'text', text: JSON.stringify({ ...payload, image: undefined }) }];
  if (payload?.image?.base64) {
    content.push(toImagePart(payload.image, 'low'));
  }
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: payload?.image?.base64 ? 'vision' : 'fast',
    taskLabel: 'match-moodboard-concept',
    schemaName: 'MoodboardConceptMatch',
    schema: {
      type: 'object',
      properties: {
        referenceId: { type: 'string' },
        role: { type: 'string' },
        confidence: { type: 'number' },
        reason: { type: 'string' },
      },
      required: ['role', 'reason'],
    },
    systemPrompt: 'Match the moodboard image to a concept reference. Never assign composition/lighting/color items as character identity.',
    userPrompt: content,
    temperature: 0.2,
    maxTokens: 800,
  });
  return res.data;
};

export const interpretSetDesignCommand = async (payload: any): Promise<{ actions: SetDesignCopilotAction[]; message?: string }> => {
  const res = await llmRouter.generateStructured<{ actions: SetDesignCopilotAction[]; message?: string }>({
    slot: 'planner',
    taskLabel: 'set-design-copilot',
    schemaName: 'SetDesignActions',
    schema: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string' },
              target: { type: 'string' },
              params: { type: 'object' },
              explanation: { type: 'string' },
            },
            required: ['type'],
          },
        },
        message: { type: 'string' },
      },
      required: ['actions'],
    },
    systemPrompt: 'Translate the user instruction into structured 3D set design actions.',
    userPrompt: JSON.stringify(payload),
    temperature: 0.2,
    maxTokens: 2000,
  });
  return res.data;
};

export const reviewShotVisualContinuity = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'reviewer',
    taskLabel: 'review-shot-visual-continuity',
    schemaName: 'ShotVisualContinuity',
    schema: {
      type: 'object',
      properties: {
        score: { type: 'number' },
        issues: { type: 'array', items: { type: 'string' } },
        suggestions: { type: 'array', items: { type: 'string' } },
        summary: { type: 'string' },
      },
      required: ['summary', 'issues'],
    },
    systemPrompt: 'Review shot continuity honestly based strictly on the provided frames/metadata. Never claim to have watched video motion if only stills were provided.',
    userPrompt: JSON.stringify(args),
    temperature: 0.2,
    maxTokens: 1500,
  });
  return res.data;
};

export const reviewShotVideoWithGemini = async (payload: any): Promise<any> => {
  return reviewShotVisualContinuity(payload);
};

export const compareShotVideoTakesWithGemini = async (payload: any): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'reviewer',
    taskLabel: 'compare-shot-takes',
    schemaName: 'TakeComparison',
    schema: {
      type: 'object',
      properties: {
        winnerIndex: { type: 'integer' },
        rationale: { type: 'string' },
        notesByTake: { type: 'array', items: { type: 'string' } },
      },
      required: ['rationale'],
    },
    systemPrompt: 'Compare candidate takes based on the supplied evidence metrics and frame notes.',
    userPrompt: JSON.stringify(payload),
    temperature: 0.2,
    maxTokens: 1500,
  });
  return res.data;
};

export const analyzeProjectDraft = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'reviewer',
    taskLabel: 'analyze-project-draft',
    schemaName: 'ProjectDraftAnalysis',
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        strengths: { type: 'array', items: { type: 'string' } },
        risks: { type: 'array', items: { type: 'string' } },
        nextSteps: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'risks', 'nextSteps'],
    },
    systemPrompt: 'Analyze the project draft honestly across story, performance, continuity, and production risk.',
    userPrompt: JSON.stringify(args),
    temperature: 0.25,
    maxTokens: 2500,
  });
  return res.data;
};

export const reviewCinematography = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'reviewer',
    taskLabel: 'review-cinematography',
    schemaName: 'CinematographyReview',
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        issues: { type: 'array', items: { type: 'string' } },
        suggestions: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'issues'],
    },
    systemPrompt: 'Review shot framing, lens choices, lighting direction, and axis continuity.',
    userPrompt: JSON.stringify(args),
    temperature: 0.25,
    maxTokens: 1800,
  });
  return res.data;
};

export const analyzeFramesWithNeurocinematics = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'vision',
    taskLabel: 'analyze-frames-neurocinematics',
    schemaName: 'NeurocinematicsAnalysis',
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        attentionNotes: { type: 'array', items: { type: 'string' } },
        pacingNotes: { type: 'array', items: { type: 'string' } },
        score: { type: 'number' },
      },
      required: ['summary'],
    },
    systemPrompt: 'Provide structured visual attention and pacing hypotheses from sampled frames. Clearly label observations as hypotheses, not clinical measurements.',
    userPrompt: JSON.stringify(args),
    temperature: 0.3,
    maxTokens: 2000,
  });
  return res.data;
};

export const analyzeVideoWithNeurocinematics = async (...args: any[]): Promise<any> => {
  return analyzeFramesWithNeurocinematics(...args);
};

export const analyzeAudioPsychoacoustics = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'fast',
    taskLabel: 'analyze-audio-psychoacoustics',
    schemaName: 'AudioPsychoacoustics',
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        loudnessNotes: { type: 'array', items: { type: 'string' } },
        recommendations: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary'],
    },
    systemPrompt: 'Interpret provided audio metrics honestly without claiming to hear raw unmeasured audio.',
    userPrompt: JSON.stringify(args),
    temperature: 0.25,
    maxTokens: 1200,
  });
  return res.data;
};

export const analyzeTargetAudience = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'reviewer',
    taskLabel: 'analyze-target-audience-hypothesis',
    schemaName: 'AudienceHypothesis',
    schema: {
      type: 'object',
      properties: {
        simulatedHypothesis: { type: 'boolean' },
        summary: { type: 'string' },
        likelyReactions: { type: 'array', items: { type: 'string' } },
        risks: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary'],
    },
    systemPrompt: 'Generate a clearly labeled simulatedHypothesis predicting potential viewer reactions. Real audience verification requires human viewers.',
    userPrompt: JSON.stringify(args),
    temperature: 0.4,
    maxTokens: 1800,
  });
  return { ...res.data, simulatedHypothesis: true };
};
