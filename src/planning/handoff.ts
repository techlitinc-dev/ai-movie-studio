/**
 * Skill handoff envelope per Appendix A of story-plan.md.
 * Locked inputs record `artifactKey@nodeVersion`; self-checks require real evidence strings.
 */

export type SkillCheckStatus = 'pass' | 'warn' | 'fail' | 'not-verified';

export type SkillSelfCheck = {
  id: string;
  label: string;
  status: SkillCheckStatus;
  evidence: string;
};

export type SkillHandoffEnvelope<TPayload> = {
  skillName: string;
  stageId: string;
  lockedInputs: string[];
  approvalStatus: 'open' | 'locked' | 'reopened' | 'modified-since-lock';
  selfChecks: SkillSelfCheck[];
  payload: TPayload;
  createdAt: string;
};

export const wrapSkillHandoff = <TPayload>(input: {
  skillName: string;
  stageId: string;
  lockedInputs: string[];
  approvalStatus: SkillHandoffEnvelope<TPayload>['approvalStatus'];
  selfChecks: SkillSelfCheck[];
  payload: TPayload;
  nowIso?: string;
}): SkillHandoffEnvelope<TPayload> => {
  const sanitizedChecks = input.selfChecks.map((check) => {
    if (check.status === 'pass' && !check.evidence.trim()) {
      return {
        ...check,
        status: 'not-verified' as SkillCheckStatus,
        evidence: 'Missing verification evidence.',
      };
    }
    return check;
  });
  return {
    skillName: input.skillName,
    stageId: input.stageId,
    lockedInputs: [...input.lockedInputs],
    approvalStatus: input.approvalStatus,
    selfChecks: sanitizedChecks,
    payload: input.payload,
    createdAt: input.nowIso ?? new Date().toISOString(),
  };
};
