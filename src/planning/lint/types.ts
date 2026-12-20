export type PlanLintSeverity = 'error' | 'warning' | 'info';

export type PlanLintIssue = {
  code: string;
  severity: PlanLintSeverity;
  message: string;
  sceneId?: string;
  beatId?: string;
  lineId?: string;
  shotId?: string;
};
