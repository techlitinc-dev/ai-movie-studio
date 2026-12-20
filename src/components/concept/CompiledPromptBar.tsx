import React from 'react';
import type { CompiledConceptPrompt } from './promptCompilers';

const CompiledPromptBar: React.FC<{
  compiled: CompiledConceptPrompt;
  prompt: string;
  negativePrompt: string;
  manualOverride: boolean;
  onPromptChange: (value: string) => void;
  onToggleOverride: (enabled: boolean) => void;
  onNegativePromptChange: (value: string) => void;
}> = ({ compiled, prompt, negativePrompt, manualOverride, onPromptChange, onToggleOverride, onNegativePromptChange }) => (
  <section className="space-y-3 border-t border-gray-800 pt-4" aria-labelledby="compiled-prompt-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h4 id="compiled-prompt-title" className="text-xs font-semibold text-gray-200">Generation prompt</h4>
        <p className="mt-0.5 text-[10px] text-gray-500">Structured choices compile automatically. Manual mode protects your edits.</p>
      </div>
      <button
        type="button"
        aria-pressed={manualOverride}
        onClick={() => onToggleOverride(!manualOverride)}
        className={`min-h-8 rounded-md border px-2.5 text-[10px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${manualOverride ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200' : 'border-gray-700 bg-gray-900 text-gray-400 hover:text-white'}`}
      >
        {manualOverride ? 'Manual prompt on' : 'Edit manually'}
      </button>
    </div>
    <textarea
      value={manualOverride ? prompt : compiled.prompt}
      onChange={(event) => onPromptChange(event.target.value)}
      readOnly={!manualOverride}
      rows={6}
      aria-label="Compiled generation prompt"
      className={`w-full resize-y rounded-md border px-3 py-2.5 font-mono text-[11px] leading-5 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${manualOverride ? 'border-cyan-500/40 bg-gray-950 text-gray-100' : 'border-gray-800 bg-gray-950/70 text-gray-400'}`}
    />
    <label className="block">
      <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-gray-500">Avoid / negative prompt</span>
      <textarea
        value={negativePrompt}
        onChange={(event) => onNegativePromptChange(event.target.value)}
        rows={2}
        placeholder="e.g. extra fingers, waxy skin, text, logo, distorted architecture"
        className="w-full resize-y rounded-md border border-gray-800 bg-gray-950 px-3 py-2 text-xs leading-5 text-gray-200 placeholder:text-gray-600 focus:border-cyan-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
      />
    </label>
    {compiled.suggestedLocks.length > 0 && (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[10px] uppercase tracking-wider text-gray-500">Identity details carried forward</span>
        {compiled.suggestedLocks.map((lock) => (
          <span key={lock} className="rounded border border-gray-700 bg-gray-900 px-2 py-1 text-[10px] text-gray-300">
            {lock}
          </span>
        ))}
      </div>
    )}
  </section>
);

export default CompiledPromptBar;
