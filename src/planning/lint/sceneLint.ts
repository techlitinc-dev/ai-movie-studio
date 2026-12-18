import type { MoviePlan } from '../types';
import type { PlanLintIssue } from './types';

export const lintScenes = (plan: MoviePlan): PlanLintIssue[] => {
  const issues: PlanLintIssue[] = [];
  const coveredBeats = new Set<string>();
  const sceneBeatCoverage = new Set<string>();

  for (const shot of plan.shots) {
    for (const bid of shot.contract.beatIds ?? []) sceneBeatCoverage.add(bid);
  }

  for (let i = 0; i < plan.scenes.length; i += 1) {
    const scene = plan.scenes[i];
    for (const bid of scene.beatIds ?? []) coveredBeats.add(bid);

    // Every non-archived line must be referenced by exactly one dialogue block.
    const blockLineCounts = new Map<string, number>();
    for (const block of scene.blocks) {
      if (block.kind === 'dialogue') {
        blockLineCounts.set(block.lineId, (blockLineCounts.get(block.lineId) ?? 0) + 1);
      }
    }
    for (const line of scene.dialogueLines) {
      const count = blockLineCounts.get(line.id) ?? 0;
      if (count !== 1) {
        issues.push({
          code: 'lineBlockMismatch',
          severity: 'error',
          sceneId: scene.id,
          lineId: line.id,
          message: `Line "${line.id}" is referenced by ${count} dialogue blocks in Scene ${i + 1} (expected 1).`,
        });
      }
    }

    if (plan.shots.some((sh) => sh.sceneId === scene.id)) {
      for (const bid of scene.beatIds ?? []) {
        if (!sceneBeatCoverage.has(bid)) {
          issues.push({
            code: 'sceneBeatUncoveredByShots',
            severity: 'warning',
            sceneId: scene.id,
            beatId: bid,
            message: `Beat "${bid}" in Scene ${i + 1} is not tagged on any shot contract.`,
          });
        }
      }
    }
  }

  for (const beat of plan.beats) {
    if (!coveredBeats.has(beat.id)) {
      issues.push({
        code: 'beatNotInAnyScene',
        severity: 'warning',
        beatId: beat.id,
        message: `Beat "${beat.title}" (${beat.id}) is not yet assigned to any scene.`,
      });
    }
  }

  return issues;
};
