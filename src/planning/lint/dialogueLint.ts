import { knowledgeBeforeLine, validateDialogueKnowledge } from '../ledgers';
import type { MoviePlan } from '../types';
import { DEFAULT_BANNED_CLICHES } from './cliches';
import type { PlanLintIssue } from './types';

export const lintDialogue = (plan: MoviePlan): PlanLintIssue[] => {
  const issues: PlanLintIssue[] = [];
  const banned = [...DEFAULT_BANNED_CLICHES, ...(plan.bannedCliches ?? [])].map((p) => p.toLowerCase());

  for (const scene of plan.scenes) {
    for (const line of scene.dialogueLines) {
      const lower = line.surfaceText.toLowerCase();

      // 1. Knowledge ledger validation.
      for (const kIssue of validateDialogueKnowledge(plan, scene, line)) {
        issues.push({
          code: kIssue.code,
          severity: kIssue.severity,
          sceneId: kIssue.sceneId,
          lineId: kIssue.lineId,
          message: kIssue.message,
        });
      }

      // 2. Banned cliché check.
      for (const phrase of banned) {
        if (lower.includes(phrase)) {
          issues.push({
            code: 'bannedClichePhrase',
            severity: 'warning',
            sceneId: scene.id,
            lineId: line.id,
            message: `Line uses cliché phrase "${phrase}". Consider replacing with specific behavior or subtext.`,
          });
          break;
        }
      }

      // 3. Telling addressee a fact they already know (unless intentional reminder).
      if (lower.includes('as you know') && !line.isIntentionalReminder) {
        issues.push({
          code: 'tellingAddresseeKnownFact',
          severity: 'warning',
          sceneId: scene.id,
          lineId: line.id,
          message: `Line contains expository "as you know" phrasing; mark isIntentionalReminder if deliberate accusation.`,
        });
      } else if (!line.isIntentionalReminder && line.factIdsReferenced.length > 0 && line.addresseeIds.length > 0) {
        const kb = knowledgeBeforeLine(plan, scene.id, line.id);
        if (kb.knows.some((f) => line.factIdsReferenced.includes(f))) {
          // Only flag on explicit "you know" style reminders to avoid false positives on normal questions.
          if (/\bremember\b|\byou already know\b|\blike i told you\b/i.test(lower)) {
            issues.push({
              code: 'tellingAddresseeKnownFact',
              severity: 'info',
              sceneId: scene.id,
              lineId: line.id,
              message: `Possible reminder of already-known fact (${line.factIdsReferenced.join(', ')}); verify dramatic purpose.`,
            });
          }
        }
      }

      // 4. Parenthetical length hygiene.
      if (line.parenthetical && line.parenthetical.trim().split(/\s+/).length > 10) {
        issues.push({
          code: 'parentheticalTooLong',
          severity: 'warning',
          sceneId: scene.id,
          lineId: line.id,
          message: `Parenthetical exceeds 10 words; move physical action to an action block.`,
        });
      }
    }
  }

  return issues;
};
