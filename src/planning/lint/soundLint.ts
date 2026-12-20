import type { MoviePlan } from '../types';
import type { PlanLintIssue } from './types';

export const lintSoundAndShots = (plan: MoviePlan): PlanLintIssue[] => {
  const issues: PlanLintIssue[] = [];
  const roomToneByAcousticId = new Map<string, string>();

  for (const shot of plan.shots) {
    if (shot.contract.cameraMotion.kind !== 'locked-off' && !shot.contract.cameraMotion.whyMove?.trim()) {
      issues.push({
        code: 'unmotivatedCameraMove',
        severity: 'warning',
        sceneId: shot.sceneId,
        shotId: shot.id,
        message: `Shot "${shot.contract.shotId}" uses camera move "${shot.contract.cameraMotion.kind}" without whyMove motivation.`,
      });
    }
    if (shot.contract.cameraMotion.kind === 'locked-off' && !shot.contract.ambientMotionInFrame?.trim()) {
      issues.push({
        code: 'missingAmbientMotionOnLockedShot',
        severity: 'info',
        sceneId: shot.sceneId,
        shotId: shot.id,
        message: `Locked-off shot "${shot.contract.shotId}" is missing ambientMotionInFrame.`,
      });
    }
  }

  for (const scene of plan.scenes) {
    const acousticId = scene.soundPlan?.locationAcousticId;
    if (!acousticId) continue;
    const prevTone = roomToneByAcousticId.get(acousticId);
    if (prevTone !== undefined && prevTone !== scene.soundPlan.roomTonePrompt) {
      issues.push({
        code: 'roomToneDriftAcrossLocation',
        severity: 'warning',
        sceneId: scene.id,
        message: `Location acoustic ID "${acousticId}" has inconsistent roomTonePrompt across scenes.`,
      });
    } else {
      roomToneByAcousticId.set(acousticId, scene.soundPlan.roomTonePrompt);
    }
  }

  return issues;
};
