/**
 * Canonical root-object JSON Schemas for planning stages S1–S10.
 * All schemas use additionalProperties: false on objects for OpenAI strict compatibility.
 */

import type { JsonSchema } from '../../llm';

export const S1_CONTRACT_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'titleSuggestion',
    'logline',
    'genrePromise',
    'audience',
    'entryEmotion',
    'dramaticQuestion',
    'emotionalMixture',
    'contentBoundaries',
    'proposedTargetResidueOptions',
    'recommendedResidueIndex',
    'targetRuntimeSec',
    'assumptionsToConfirm',
  ],
  properties: {
    titleSuggestion: { type: 'string' },
    logline: { type: 'string' },
    genrePromise: { type: 'string' },
    audience: { type: 'string' },
    entryEmotion: { type: 'string' },
    dramaticQuestion: { type: 'string' },
    emotionalMixture: { type: 'string' },
    contentBoundaries: { type: 'array', items: { type: 'string' } },
    proposedTargetResidueOptions: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'statement', 'proofEventSketch', 'riskNote'],
        properties: {
          label: { type: 'string' },
          statement: { type: 'string' },
          proofEventSketch: { type: 'string' },
          riskNote: { type: 'string' },
        },
      },
    },
    recommendedResidueIndex: { type: 'integer', minimum: 0, maximum: 2 },
    targetRuntimeSec: { type: 'number', minimum: 10 },
    assumptionsToConfirm: { type: 'array', items: { type: 'string' } },
  },
};

export const S2_STORY_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['storyCard', 'sequences', 'initialFacts', 'setupPayoffs'],
  properties: {
    storyCard: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'logline', 'want', 'need', 'protectiveBelief', 'arcType', 'opposingForces', 'finalCostlyChoice', 'openingImage', 'finalImage'],
      properties: {
        title: { type: 'string' },
        logline: { type: 'string' },
        want: { type: 'string' },
        need: { type: 'string' },
        protectiveBelief: { type: 'string' },
        arcType: { type: 'string' },
        opposingForces: { type: 'array', items: { type: 'string' } },
        finalCostlyChoice: { type: 'string' },
        openingImage: { type: 'string' },
        finalImage: { type: 'string' },
      },
    },
    sequences: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clientKey', 'label', 'dramaticQuestion', 'weight'],
        properties: {
          clientKey: { type: 'string' },
          label: { type: 'string' },
          dramaticQuestion: { type: 'string' },
          weight: { type: 'number', minimum: 0.01 },
        },
      },
    },
    initialFacts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clientKey', 'statement'],
        properties: {
          clientKey: { type: 'string' },
          statement: { type: 'string' },
        },
      },
    },
    setupPayoffs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clientKey', 'label', 'setupDescription', 'payoffDescription'],
        properties: {
          clientKey: { type: 'string' },
          label: { type: 'string' },
          setupDescription: { type: 'string' },
          payoffDescription: { type: 'string' },
        },
      },
    },
  },
};

export const S3_CHARACTER_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['characters'],
  properties: {
    characters: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'speakerLabel', 'description', 'coreWant', 'defenseMechanism', 'voiceBaseline', 'neverSayList'],
        properties: {
          name: { type: 'string' },
          speakerLabel: { type: 'string' },
          description: { type: 'string' },
          coreWant: { type: 'string' },
          defenseMechanism: { type: 'string' },
          voiceBaseline: { type: 'string' },
          neverSayList: { type: 'array', items: { type: 'string' } },
          signaturePhrases: { type: 'array', items: { type: 'string' } },
          dominantHand: { type: 'string' },
          restingFace: { type: 'string' },
        },
      },
    },
  },
};

export const S4_BEATS_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['beats'],
  properties: {
    beats: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clientKey', 'title', 'summary', 'fromState', 'toState', 'stimulus', 'intention', 'action', 'reaction', 'motive', 'obstacle', 'stakes', 'subtext', 'intensityCeiling', 'targetSeconds'],
        properties: {
          clientKey: { type: 'string' },
          title: { type: 'string' },
          summary: { type: 'string' },
          fromState: { type: 'string' },
          toState: { type: 'string' },
          stimulus: { type: 'string' },
          intention: { type: 'string' },
          action: { type: 'string' },
          reaction: { type: 'string' },
          motive: { type: 'string' },
          obstacle: { type: 'string' },
          stakes: { type: 'string' },
          subtext: { type: 'string' },
          intensityCeiling: { type: 'number', minimum: 0, maximum: 1 },
          targetSeconds: { type: 'number', minimum: 1 },
        },
      },
    },
  },
};

export const S5_SCENES_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['scenes'],
  properties: {
    scenes: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['slugline', 'locationName', 'storyDay', 'sceneGoal', 'obstacle', 'valueAtStake', 'entryCharge', 'exitCharge', 'turnDescription', 'presentCharacterNames', 'blocks'],
        properties: {
          slugline: { type: 'string' },
          locationName: { type: 'string' },
          storyDay: { type: 'integer', minimum: 1 },
          sceneGoal: { type: 'string' },
          obstacle: { type: 'string' },
          valueAtStake: { type: 'string' },
          entryCharge: { type: 'string', enum: ['+', '-', 'neutral'] },
          exitCharge: { type: 'string', enum: ['+', '-', 'neutral'] },
          turnDescription: { type: 'string' },
          presentCharacterNames: { type: 'array', items: { type: 'string' } },
          blocks: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'text'],
              properties: {
                kind: { type: 'string', enum: ['action', 'dialogue', 'transition'] },
                text: { type: 'string' },
                speakerLabel: { type: 'string' },
                parenthetical: { type: 'string' },
                subtext: { type: 'string' },
                tactic: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
};

export const S6_PATCHES_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['patches'],
  properties: {
    patches: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['sceneId', 'rationale', 'operations'],
        properties: {
          sceneId: { type: 'string' },
          rationale: { type: 'string' },
          operations: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['op', 'reason'],
              properties: {
                op: { type: 'string', enum: ['keep', 'rewrite-line', 'cut-line', 'replace-action'] },
                lineId: { type: 'string' },
                blockId: { type: 'string' },
                newText: { type: 'string' },
                reason: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
};

export const S7_SHOTS_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['shots'],
  properties: {
    shots: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'sceneId',
          'beatIds',
          'dialogueRole',
          'targetDurationSec',
          'scenePurpose',
          'audienceInformation',
          'pointOfView',
          'startState',
          'primaryAction',
          'peakPoseSummary',
          'endPoseSummary',
          'performance',
          'framing',
          'subjectScreenPlacement',
          'cameraKind',
          'cameraAmplitude',
          'cameraSpeed',
          'cameraWhyMove',
          'lighting',
          'ambientMotionInFrame',
          'sound',
          'linkedLineIds',
        ],
        properties: {
          sceneId: { type: 'string' },
          beatIds: { type: 'array', items: { type: 'string' } },
          dialogueRole: { type: 'string' },
          targetDurationSec: { type: 'number', minimum: 1 },
          scenePurpose: { type: 'string' },
          audienceInformation: { type: 'string' },
          pointOfView: { type: 'string' },
          startState: { type: 'string' },
          primaryAction: { type: 'string' },
          peakPoseSummary: { type: 'string' },
          endPoseSummary: { type: 'string' },
          performance: { type: 'string' },
          framing: { type: 'string' },
          subjectScreenPlacement: { type: 'string', enum: ['left-third', 'center', 'right-third'] },
          cameraKind: { type: 'string' },
          cameraAmplitude: { type: 'string', enum: ['minimal', 'small', 'medium', 'large'] },
          cameraSpeed: { type: 'string', enum: ['very-slow', 'slow', 'steady', 'brisk', 'fast', 'snap'] },
          cameraWhyMove: { type: 'string' },
          lighting: { type: 'string' },
          ambientMotionInFrame: { type: 'string' },
          sound: { type: 'string' },
          linkedLineIds: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};

export const S7B_REVIEW_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict'],
  properties: {
    verdict: { type: 'string', enum: ['pass', 'pass-with-notes', 'revise'] },
    globalNotes: { type: 'array', items: { type: 'string' } },
    acting: {
      type: 'object',
      additionalProperties: false,
      properties: {
        plasticSkinRisk: { type: 'string', enum: ['low', 'medium', 'high'] },
        artificialActingFindings: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['shotKey', 'issue', 'rewrite'],
            properties: {
              shotKey: { type: 'string', description: 'e.g. "sc-2/1" = agent scene 2, shot order 1.' },
              issue: { type: 'string' },
              rewrite: { type: 'string', description: 'Replacement performance direction (observable behavior, not adjectives).' },
            },
          },
        },
        skinTextureDirective: { type: 'string', description: 'Note confirming skin-texture / no-retouching clauses were added to prompts.' },
      },
    },
    mood: {
      type: 'object',
      additionalProperties: false,
      properties: {
        paletteLightCoherence: { type: 'string', enum: ['pass', 'fail'] },
        findings: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['sceneId', 'issue', 'fix'],
            properties: {
              sceneId: { type: 'string' },
              issue: { type: 'string' },
              fix: { type: 'string' },
            },
          },
        },
      },
    },
    cinematic: {
      type: 'object',
      additionalProperties: false,
      properties: {
        unmotivatedCameraFindings: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['shotKey', 'issue', 'fix'],
            properties: {
              shotKey: { type: 'string' },
              issue: { type: 'string' },
              fix: { type: 'string' },
            },
          },
        },
        coverageNotes: { type: 'array', items: { type: 'string' } },
      },
    },
    story: {
      type: 'object',
      additionalProperties: false,
      properties: {
        logicHoles: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['where', 'issue', 'fix'],
            properties: {
              where: { type: 'string' },
              issue: { type: 'string' },
              fix: { type: 'string' },
            },
          },
        },
        agencyChecks: { type: 'string', enum: ['pass', 'fail'] },
      },
    },
    dialogue: {
      type: 'object',
      additionalProperties: false,
      properties: {
        replacedLines: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['lineId', 'before', 'after', 'why'],
            properties: {
              lineId: { type: 'string', description: 'Agent numbering, e.g. "sc2-line-1".' },
              before: { type: 'string' },
              after: { type: 'string' },
              why: { type: 'string' },
            },
          },
        },
        aloudRhythm: { type: 'string', enum: ['pass', 'fail'] },
      },
    },
    promptPatches: {
      type: 'object',
      additionalProperties: false,
      properties: {
        imagePromptPatches: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['shotKey', 'replace'],
            properties: {
              shotKey: { type: 'string' },
              replace: { type: 'string', description: 'Full replacement image prompt.' },
            },
          },
        },
        videoPromptPatches: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['shotKey', 'replace'],
            properties: {
              shotKey: { type: 'string' },
              replace: { type: 'string', description: 'Full replacement video prompt.' },
            },
          },
        },
      },
    },
  },
};

export const STAGE_SCHEMA_REGISTRY: Record<string, JsonSchema> = {
  's1-contract': S1_CONTRACT_SCHEMA,
  's2-story': S2_STORY_SCHEMA,
  's3-characters': S3_CHARACTER_SCHEMA,
  's4-beats': S4_BEATS_SCHEMA,
  's5-scenes': S5_SCENES_SCHEMA,
  's6-polish': S6_PATCHES_SCHEMA,
  's7-shots': S7_SHOTS_SCHEMA,
  's7b-review': S7B_REVIEW_SCHEMA,
};
