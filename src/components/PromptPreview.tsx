import React, { useMemo, useState } from 'react';
import { adaptPromptForModel, promptStyleGuide, resolvePromptFamily, type PromptKind } from '../services/promptStyle';
import { lintShotVideoPrompt, type ShotPromptIssue } from '../utils/shotVideoPrompt';
import { lintImagePrompt } from '../utils/imagePromptRecipes';

const SEVERITY_STYLE: Record<ShotPromptIssue['severity'], string> = {
  high: 'bg-red-500/15 text-red-300 border-red-500/30',
  medium: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  low: 'bg-gray-500/15 text-gray-300 border-gray-500/30',
};

const PromptPreview: React.FC<{
  modelId: string | null | undefined;
  modelLabel?: string;
  prompt: string;
  kind: PromptKind;
  aspectRatio?: string;
  hasReferences?: boolean;
  durationSeconds?: number;
  negatives?: string[];
  /** Shown instead of the preview when the prompt is still empty. */
  emptyHint?: string;
}> = ({ modelId, modelLabel, prompt, kind, aspectRatio, hasReferences, durationSeconds, negatives, emptyHint }) => {
  const [copied, setCopied] = useState(false);
  const isAuto = !modelId || modelId === 'auto';
  const shaped = useMemo(() => {
    if (!prompt.trim()) return '';
    if (isAuto) return prompt.trim();
    try {
      return adaptPromptForModel(modelId, prompt, { kind, aspectRatio, hasReferences, durationSeconds, negatives });
    } catch {
      return prompt.trim();
    }
  }, [modelId, prompt, kind, aspectRatio, hasReferences, durationSeconds, negatives, isAuto]);

  const issues = useMemo<ShotPromptIssue[]>(() => {
    if (!prompt.trim()) return [];
    if (kind === 'video') {
      return lintShotVideoPrompt(prompt, {
        durationSeconds,
        hasDialogue: /\b(says|speaks|dialogue)\b/i.test(prompt),
      });
    }
    return lintImagePrompt(prompt);
  }, [kind, prompt, durationSeconds]);

  if (!prompt.trim()) {
    return emptyHint ? <p className="pk-hint prompt-preview__empty">{emptyHint}</p> : null;
  }
  const family = isAuto ? 'chosen at run time' : resolvePromptFamily(modelId, kind);
  const changed = shaped.trim() !== prompt.trim();
  const guide = isAuto
    ? 'Auto picks the model when you generate; the prompt is shaped for it at that moment.'
    : promptStyleGuide(modelId, kind).replace(/^Target model:[^.]*\.\s*/, '');
  const jeffNote = family === 'midjourney' ? ' Jeff adds --ar, --sref/--oref and the default --v 8.2 --style raw at submit time.' : '';
  const highCount = issues.filter((issue) => issue.severity === 'high').length;

  return (
    <details className="phase-settings prompt-preview">
      <summary>
        <span>Prompt for {modelLabel || modelId || 'model'}</span>
        <small>
          {family}{changed ? ' · reshaped' : ' · as written'}
          {issues.length > 0 ? ` · ${issues.length} audit note${issues.length > 1 ? 's' : ''}` : ' · audit clean'}
        </small>
      </summary>
      <div className="phase-settings__body prompt-preview__body">
        <pre className="prompt-preview__text">{shaped}</pre>
        {issues.length > 0 && (
          <div className="prompt-preview__audit space-y-1 my-2" data-automation-id="prompt-audit">
            {issues.map((issue, index) => (
              <div key={`${issue.rule}-${index}`} className={`text-[11px] px-2 py-1 rounded border ${SEVERITY_STYLE[issue.severity]}`}>
                <span className="font-semibold uppercase mr-1">{issue.severity}</span>
                {issue.message}
              </div>
            ))}
          </div>
        )}
        <div className="prompt-preview__foot">
          <span className="pk-hint">
            {highCount > 0 ? `${highCount} high-severity issue${highCount > 1 ? 's' : ''} — review before spending a generation. ` : ''}
            {guide}{jeffNote}
          </span>
          <button
            type="button"
            className="edit-text-btn edit-text-btn--outline"
            onClick={() => {
              void navigator.clipboard?.writeText(shaped);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
    </details>
  );
};

export default PromptPreview;
