/**
 * Deterministic earliest-cause failure router (Section 6.14).
 */

export type FailureOwner =
  | 'intent'
  | 'story'
  | 'character'
  | 'beat'
  | 'scene'
  | 'dialogue'
  | 'shot'
  | 'reference'
  | 'prompt'
  | 'model'
  | 'edit';

export type FailureRouteResult = {
  targetNodeId: string;
  actionKind: 'rerun-stage' | 'recompile-prompt' | 'human-review' | 'adjust-edit';
  llmTokensExpected: 'none' | 'low' | 'normal';
  explanation: string;
};

export const routeFailureToDagNode = (
  fixOwner: FailureOwner,
  ids: { sequenceId?: string; sceneId?: string; shotId?: string } = {},
): FailureRouteResult => {
  switch (fixOwner) {
    case 'intent':
      return {
        targetNodeId: 's1-contract',
        actionKind: 'human-review',
        llmTokensExpected: 'none',
        explanation: 'Revisit Creative Contract & target residue with human confirmation.',
      };
    case 'story':
      return {
        targetNodeId: 's2-story',
        actionKind: 'rerun-stage',
        llmTokensExpected: 'normal',
        explanation: 'Revise story structure, sequence arc, or setup/payoff.',
      };
    case 'character':
      return {
        targetNodeId: 's3-characters',
        actionKind: 'rerun-stage',
        llmTokensExpected: 'low',
        explanation: 'Update Acting Bible, voice lock, or idiolect profile.',
      };
    case 'beat':
      return {
        targetNodeId: ids.sequenceId ? `beats:${ids.sequenceId}` : 's4-beats',
        actionKind: 'rerun-stage',
        llmTokensExpected: 'normal',
        explanation: 'Fix playable beat turn, motive, or intensity ceiling.',
      };
    case 'scene':
      return {
        targetNodeId: ids.sequenceId ? `scene-batch:${ids.sequenceId}` : 's5-scenes',
        actionKind: 'rerun-stage',
        llmTokensExpected: 'normal',
        explanation: 'Revise scene blocking, staging, or turn description.',
      };
    case 'dialogue':
      return {
        targetNodeId: ids.sceneId ? `scene:${ids.sceneId}` : 's6-polish',
        actionKind: 'rerun-stage',
        llmTokensExpected: 'low',
        explanation: 'Run targeted Dialogue Doctor patch preserving line IDs.',
      };
    case 'shot':
      return {
        targetNodeId: ids.sequenceId ? `shot-plan-batch:${ids.sequenceId}` : 's7-shots',
        actionKind: 'rerun-stage',
        llmTokensExpected: 'low',
        explanation: 'Adjust shot contract, framing, camera motivation, or dialogue split.',
      };
    case 'reference':
      return {
        targetNodeId: ids.shotId ? `ref:${ids.shotId}` : 'concept',
        actionKind: 'human-review',
        llmTokensExpected: 'none',
        explanation: 'Replace or regenerate clean reference image/expression sheet.',
      };
    case 'prompt':
      return {
        targetNodeId: ids.shotId ? `compile:${ids.shotId}` : 'compile-prompts',
        actionKind: 'recompile-prompt',
        llmTokensExpected: 'none',
        explanation: 'Pure-code prompt recompile for target model profile (0 LLM tokens).',
      };
    case 'model':
      return {
        targetNodeId: 's9-pilots',
        actionKind: 'human-review',
        llmTokensExpected: 'none',
        explanation: 'Switch backend/model or split clip turns to match model limits.',
      };
    case 'edit':
      return {
        targetNodeId: 's10-verify',
        actionKind: 'adjust-edit',
        llmTokensExpected: 'none',
        explanation: 'Trim in/out point or add J/L audio bridge in assembly.',
      };
  }
};
