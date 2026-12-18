import React, { useState } from 'react';
import {
  assignProfileToAllTextRoles,
  isLocalProfile,
  LLM_PRESETS,
  listModels,
  normalizeBaseUrl,
  probeModelCapabilitiesWithClient,
  chatCompletion,
  embed,
  setCachedModels,
  upsertLlmProfile,
  type LlmPreset,
  type LlmProfile,
} from '../../llm';
import { CheckCircleIcon, LockIcon } from '../icons';

interface QuickLlmSetupProps {
  onConfigured?: () => void;
  compact?: boolean;
}

export const QuickLlmSetup: React.FC<QuickLlmSetupProps> = ({ onConfigured, compact = false }) => {
  const [presetId, setPresetId] = useState<string>('ollama');
  const [baseUrl, setBaseUrl] = useState<string>('http://127.0.0.1:11434/v1');
  const [model, setModel] = useState<string>('');
  const [apiKey, setApiKey] = useState<string>('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [status, setStatus] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');

  const preset: LlmPreset = LLM_PRESETS.find((p) => p.id === presetId) ?? LLM_PRESETS[0];
  const local = isLocalProfile({ kind: preset.kind, baseUrl });

  const handleSelectPreset = (nextId: string) => {
    setPresetId(nextId);
    const next = LLM_PRESETS.find((p) => p.id === nextId);
    if (next) {
      setBaseUrl(next.baseUrl);
      setConnected(false);
      setError('');
      setStatus('');
    }
  };

  const buildProfile = (): LlmProfile => ({
    id: `quick-${preset.id}`,
    label: preset.label,
    kind: preset.kind,
    baseUrl: normalizeBaseUrl(baseUrl),
    appendV1Path: true,
    hasApiKey: Boolean(apiKey.trim()),
    useElectronBridge: 'auto',
    headers: preset.defaultHeaders,
    timeoutMs: preset.defaultTimeoutMs,
    maxConcurrent: preset.defaultMaxConcurrent,
    inputPricePer1M: preset.defaultInputPricePer1M,
    outputPricePer1M: preset.defaultOutputPricePer1M,
    currency: 'USD',
    enabled: true,
  });

  const handleFetchModels = async () => {
    setError('');
    setBusy(true);
    setStatus('Fetching models…');
    try {
      const profile = buildProfile();
      const models = await listModels(profile, apiKey.trim() || undefined);
      setAvailableModels(models.map((m) => m.id));
      if (!model && models.length > 0) setModel(models[0].id);
      setStatus(`Found ${models.length} model(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus('');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndTest = async () => {
    if (!baseUrl.trim()) {
      setError('Enter an endpoint base URL.');
      return;
    }
    if (!model.trim()) {
      setError('Enter or select a model name.');
      return;
    }
    setError('');
    setBusy(true);
    setConnected(false);
    try {
      const profile = buildProfile();
      upsertLlmProfile(profile, apiKey.trim() || undefined);
      assignProfileToAllTextRoles(profile.id, model.trim());
      const probe = await probeModelCapabilitiesWithClient(
        profile,
        model.trim(),
        { listModels, chatCompletion, embed },
        {
          apiKey: apiKey.trim() || undefined,
          testTools: true,
          onProgress: (label) => setStatus(label),
        },
      );
      if (probe.models.length > 0) {
        setCachedModels(profile.id, probe.models);
        setAvailableModels(probe.models.map((m) => m.id));
      }
      if (probe.capabilities.chatOk) {
        setConnected(true);
        setStatus(
          `Connected · JSON ${probe.capabilities.supportsJsonSchema || probe.capabilities.supportsJsonObject ? '✓' : 'prompt-only'} · Tools ${probe.capabilities.supportsTools ? '✓' : '✗'}`,
        );
        onConfigured?.();
      } else {
        setError(probe.capabilities.lastProbeErrors?.chat || 'Chat probe failed.');
        setStatus('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`settings-provider ${connected ? 'settings-provider--on' : ''}`}>
      <div className="settings-provider__head">
        <div className="settings-provider__name">
          <span className={`settings-provider__dot ${connected ? 'settings-provider__dot--on' : ''}`} aria-hidden="true" />
          <strong>OpenAI-compatible LLM</strong>
          <span className="pk-chip pk-chip--accent">required for scripts &amp; agents</span>
          {connected && (
            <span className="pk-chip pk-chip--ok">
              <CheckCircleIcon className="w-3 h-3" />
              connected
            </span>
          )}
        </div>
      </div>

      <div className={compact ? 'grid grid-cols-1 gap-2 mt-2' : 'grid grid-cols-1 md:grid-cols-2 gap-2 mt-2'}>
        <label className="text-xs text-gray-300 space-y-1">
          <span>Provider preset</span>
          <select
            className="w-full rounded bg-gray-900 border border-gray-700 px-2 py-1.5 text-sm text-gray-100"
            value={presetId}
            onChange={(e) => handleSelectPreset(e.target.value)}
          >
            {LLM_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs text-gray-300 space-y-1">
          <span>Base URL</span>
          <input
            type="text"
            className="w-full rounded bg-gray-900 border border-gray-700 px-2 py-1.5 text-sm text-gray-100"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            spellCheck={false}
          />
        </label>

        <label className="text-xs text-gray-300 space-y-1">
          <span>Model name</span>
          <input
            type="text"
            list={`quick-llm-models-${presetId}`}
            className="w-full rounded bg-gray-900 border border-gray-700 px-2 py-1.5 text-sm text-gray-100"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={local ? 'e.g. qwen3.5:9b' : 'e.g. gpt-4o-mini'}
            spellCheck={false}
          />
          <datalist id={`quick-llm-models-${presetId}`}>
            {availableModels.map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>
        </label>

        <label className="text-xs text-gray-300 space-y-1">
          <span>API key {local ? '(optional for local)' : ''}</span>
          <span className="settings-provider__field !mt-0">
            <LockIcon className="w-3.5 h-3.5" />
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={local ? 'Optional' : 'sk-…'}
              autoComplete="off"
              spellCheck={false}
            />
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={handleFetchModels} disabled={busy}>
          Fetch models
        </button>
        <button type="button" className="edit-text-btn" onClick={handleSaveAndTest} disabled={busy}>
          {busy ? 'Testing…' : 'Save & test connection'}
        </button>
        {status && <span className="text-xs text-emerald-300">{status}</span>}
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>
    </div>
  );
};
export default QuickLlmSetup;
