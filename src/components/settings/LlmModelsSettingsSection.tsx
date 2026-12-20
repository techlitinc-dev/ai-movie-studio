import React, { useMemo, useState } from 'react';
import {
  ALL_LLM_SLOTS,
  assignProfileToAllTextRoles,
  chatCompletion,
  deleteLlmProfile,
  embed,
  getCachedModels,
  getCapabilityReadiness,
  getLlmSettings,
  getModelCapabilities,
  getProfileApiKey,
  isLocalProfile,
  listModels,
  LLM_PRESETS,
  normalizeBaseUrl,
  probeModelCapabilitiesWithClient,
  redactApiKey,
  sanitizeProfileHeaders,
  saveLlmSettings,
  setCachedModels,
  setProfileApiKey,
  upsertLlmProfile,
  type LlmEndpointKind,
  type LlmProfile,
  type LlmSettingsV1,
  type LlmSlot,
  type StructuredOutputMode,
} from '../../llm';
import { CheckCircleIcon, LockIcon } from '../icons';

const SLOT_DESCRIPTIONS: Record<LlmSlot, { label: string; desc: string }> = {
  planner: { label: 'Planner', desc: 'Story structure, beats, scene cards, shot contracts (strong JSON reasoning).' },
  writer: { label: 'Writer', desc: 'Screenplay scenes and dialogue prose (voice & style).' },
  reviewer: { label: 'Reviewer', desc: 'Script/Dialogue Doctor and review (separate model from writer recommended).' },
  fast: { label: 'Fast', desc: 'Extraction, tags, summaries, quick rewrites.' },
  agent: { label: 'Agent', desc: 'Tool-calling Showrunner & Assistant (needs tools capability).' },
  vision: { label: 'Vision', desc: 'Frame, keyframe & moodboard inspection (needs vision).' },
  embedding: { label: 'Embedding', desc: 'Reference retrieval embeddings (optional — falls back to BM25).' },
  transcription: { label: 'Transcription', desc: 'Speech-to-text /audio/transcriptions (optional).' },
  speech: { label: 'Speech (TTS)', desc: 'Optional /audio/speech TTS (ElevenLabs used if configured).' },
};

const makeBlankProfile = (): LlmProfile => ({
  id: `llm-${Date.now().toString(36)}`,
  label: 'New Endpoint',
  kind: 'custom',
  baseUrl: '',
  appendV1Path: true,
  hasApiKey: false,
  useElectronBridge: 'auto',
  timeoutMs: 240_000,
  maxConcurrent: 4,
  currency: 'USD',
  enabled: true,
});

interface LlmModelsSettingsSectionProps {
  onSettingsChanged?: () => void;
}

export const LlmModelsSettingsSection: React.FC<LlmModelsSettingsSectionProps> = ({ onSettingsChanged }) => {
  const [settings, setSettings] = useState<LlmSettingsV1>(() => getLlmSettings());
  const [editing, setEditing] = useState<LlmProfile | null>(() => settings.profiles[0] ? { ...settings.profiles[0] } : null);
  const [editingApiKey, setEditingApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [extraBodyText, setExtraBodyText] = useState(() => (editing?.extraBody ? JSON.stringify(editing.extraBody, null, 2) : ''));
  const [headersText, setHeadersText] = useState(() =>
    editing?.headers ? Object.entries(editing.headers).map(([k, v]) => `${k}: ${v}`).join('\n') : '',
  );
  const [queryText, setQueryText] = useState(() =>
    editing?.queryParams ? Object.entries(editing.queryParams).map(([k, v]) => `${k}=${v}`).join('\n') : '',
  );
  const [testTools, setTestTools] = useState(true);
  const [testVision, setTestVision] = useState(false);
  const [probeModel, setProbeModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const readiness = useMemo(() => getCapabilityReadiness(settings), [settings]);

  const syncSettings = (next: LlmSettingsV1) => {
    setSettings(next);
    onSettingsChanged?.();
  };

  const selectProfileForEdit = (profile: LlmProfile) => {
    setEditing({ ...profile });
    setEditingApiKey('');
    setShowKey(false);
    setExtraBodyText(profile.extraBody ? JSON.stringify(profile.extraBody, null, 2) : '');
    setHeadersText(profile.headers ? Object.entries(profile.headers).map(([k, v]) => `${k}: ${v}`).join('\n') : '');
    setQueryText(profile.queryParams ? Object.entries(profile.queryParams).map(([k, v]) => `${k}=${v}`).join('\n') : '');
    const cached = getCachedModels(profile.id);
    setProbeModel(
      settings.slots.planner?.profileId === profile.id
        ? settings.slots.planner.model
        : cached?.models[0]?.id || '',
    );
    setErrorMsg('');
    setStatusMsg('');
  };

  const parseKvLines = (text: string, sep: ':' | '='): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const raw of text.split(/\r?\n/)) {
      const idx = raw.indexOf(sep);
      if (idx <= 0) continue;
      const k = raw.slice(0, idx).trim();
      const v = raw.slice(idx + 1).trim();
      if (k && v) out[k] = v;
    }
    return out;
  };

  const handleSaveProfile = (): LlmProfile | null => {
    if (!editing) return null;
    if (!editing.baseUrl.trim()) {
      setErrorMsg('Base URL is required.');
      return null;
    }
    let extraBody: Record<string, unknown> | undefined;
    if (extraBodyText.trim()) {
      try {
        const parsed = JSON.parse(extraBodyText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setErrorMsg('extraBody must be a JSON object.');
          return null;
        }
        extraBody = parsed as Record<string, unknown>;
      } catch {
        setErrorMsg('extraBody contains invalid JSON.');
        return null;
      }
    }
    const rawHeaders = parseKvLines(headersText, ':');
    const authAttempt = Object.keys(rawHeaders).some((k) => k.toLowerCase() === 'authorization');
    if (authAttempt) {
      setErrorMsg('Do not put Authorization in extra headers; use the API key field.');
      return null;
    }
    const saved: LlmProfile = {
      ...editing,
      baseUrl: normalizeBaseUrl(editing.baseUrl, editing.appendV1Path !== false),
      headers: sanitizeProfileHeaders(rawHeaders),
      queryParams: Object.keys(parseKvLines(queryText, '=')).length > 0 ? parseKvLines(queryText, '=') : undefined,
      extraBody,
    };
    const next = upsertLlmProfile(saved, editingApiKey.trim() ? editingApiKey.trim() : undefined);
    if (editingApiKey.trim()) {
      setProfileApiKey(saved.id, editingApiKey.trim());
    }
    setEditingApiKey('');
    setEditing(next.profiles.find((p) => p.id === saved.id) ?? saved);
    syncSettings(next);
    setErrorMsg('');
    setStatusMsg(`Saved "${saved.label}".`);
    return saved;
  };

  const handleFetchModels = async () => {
    const saved = handleSaveProfile();
    if (!saved) return;
    setBusy(true);
    setStatusMsg('Fetching models…');
    try {
      const apiKey = getProfileApiKey(saved.id);
      const models = await listModels(saved, apiKey || undefined);
      setCachedModels(saved.id, models);
      if (!probeModel && models.length > 0) setProbeModel(models[0].id);
      setStatusMsg(`Cached ${models.length} model(s) for ${saved.label}.`);
      syncSettings(getLlmSettings());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setStatusMsg('');
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    const saved = handleSaveProfile();
    if (!saved) return;
    const modelToTest = probeModel.trim() || getCachedModels(saved.id)?.models[0]?.id || '';
    if (!modelToTest) {
      setErrorMsg('Enter a model name to test or click Fetch models first.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const apiKey = getProfileApiKey(saved.id);
      const res = await probeModelCapabilitiesWithClient(
        saved,
        modelToTest,
        { listModels, chatCompletion, embed },
        {
          apiKey: apiKey || undefined,
          testTools,
          testVision,
          onProgress: (label) => setStatusMsg(label),
        },
      );
      if (res.models.length > 0) setCachedModels(saved.id, res.models);
      if (res.capabilities.chatOk) {
        const c = res.capabilities;
        setStatusMsg(
          `Verified · JSON ${c.supportsJsonSchema ? 'Schema ✓' : c.supportsJsonObject ? 'Object ✓' : 'Prompt-only'} · Tools ${c.supportsTools === true ? '✓' : c.supportsTools === false ? '✗' : '?'} · Vision ${c.supportsVision === true ? '✓' : c.supportsVision === false ? '✗' : '?'}`,
        );
      } else {
        setErrorMsg(res.capabilities.lastProbeErrors?.chat || res.capabilities.lastProbeErrors?.models || 'Connection test failed.');
      }
      syncSettings(getLlmSettings());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setStatusMsg('');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignAll = () => {
    const saved = handleSaveProfile();
    if (!saved || !probeModel.trim()) {
      setErrorMsg('Save a profile and enter a model name first.');
      return;
    }
    const caps = getModelCapabilities(saved, probeModel.trim());
    const next = assignProfileToAllTextRoles(saved.id, probeModel.trim(), { includeVision: caps.supportsVision === true });
    syncSettings(next);
    setStatusMsg(`Assigned "${probeModel.trim()}" to planner, writer, reviewer, fast, and agent.`);
  };

  const updateSlot = (slot: LlmSlot, patch: Partial<NonNullable<LlmSettingsV1['slots'][LlmSlot]>> | null) => {
    const current = getLlmSettings();
    if (patch === null) {
      syncSettings(saveLlmSettings({ ...current, slots: { ...current.slots, [slot]: null } }));
      return;
    }
    const prev = current.slots[slot] ?? { profileId: current.profiles[0]?.id || '', model: '' };
    syncSettings(saveLlmSettings({ ...current, slots: { ...current.slots, [slot]: { ...prev, ...patch } } }));
  };

  const storedKeyRedacted = editing ? redactApiKey(getProfileApiKey(editing.id)) : '';

  return (
    <div className="pk-stack space-y-5">
      <div className="settings__head">
        <h3>LLM Models (text, planning &amp; agents)</h3>
        <p className="pk-hint">
          Connect any OpenAI-compatible endpoint (OpenAI, OpenRouter, DeepSeek, Groq, Ollama, LM Studio, vLLM, Kimi, or custom gateway).
          API keys stay local in separate storage keys and are never exported into project files.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Saved endpoints list */}
        <div className="lg:col-span-4 space-y-2">
          <div className="flex items-center justify-between">
            <strong className="text-xs uppercase tracking-wider text-gray-400">Saved endpoints</strong>
            <button
              type="button"
              className="edit-text-btn edit-text-btn--outline text-xs"
              onClick={() => selectProfileForEdit(makeBlankProfile())}
            >
              + Add endpoint
            </button>
          </div>

          {settings.profiles.length === 0 && (
            <div className="p-3 rounded border border-dashed border-gray-700 text-xs text-gray-400">
              No endpoints saved yet. Click “+ Add endpoint” to configure Ollama, LM Studio, OpenRouter, OpenAI, or any custom server.
            </div>
          )}

          {settings.profiles.map((p) => {
            const active = editing?.id === p.id;
            const boundModel = settings.slots.planner?.profileId === p.id ? settings.slots.planner.model : getCachedModels(p.id)?.models[0]?.id;
            const caps = boundModel ? getModelCapabilities(p, boundModel) : null;
            return (
              <div
                key={p.id}
                className={`p-2.5 rounded border cursor-pointer ${active ? 'border-indigo-400 bg-indigo-500/10' : 'border-gray-700 bg-gray-900/40'}`}
                onClick={() => selectProfileForEdit(p)}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`settings-provider__dot ${p.enabled ? 'settings-provider__dot--on' : ''}`} />
                    <strong className="text-sm truncate">{p.label}</strong>
                  </div>
                  <button
                    type="button"
                    className="text-xs text-red-400 hover:text-red-300"
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = deleteLlmProfile(p.id);
                      syncSettings(next);
                      if (editing?.id === p.id) setEditing(next.profiles[0] ?? null);
                    }}
                  >
                    Delete
                  </button>
                </div>
                <div className="text-[11px] text-gray-400 truncate mt-0.5">{p.baseUrl || '(no URL)'}</div>
                <div className="flex flex-wrap gap-1 mt-1.5 text-[10px]">
                  <span className="pk-chip">{p.hasApiKey ? 'key saved' : isLocalProfile(p) ? 'local' : 'no key'}</span>
                  {caps?.chatOk ? (
                    <span className="pk-chip pk-chip--ok">
                      <CheckCircleIcon className="w-2.5 h-2.5" />
                      Verified · JSON {caps.supportsJsonSchema || caps.supportsJsonObject ? '✓' : 'text'} · Tools {caps.supportsTools ? '✓' : '✗'}
                    </span>
                  ) : (
                    <span className="pk-chip">Not tested</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Profile editor */}
        <div className="lg:col-span-8 space-y-3 p-3 rounded border border-gray-700 bg-gray-900/40">
          {!editing ? (
            <p className="text-xs text-gray-400">Select an endpoint or click “+ Add endpoint” to edit.</p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="text-xs text-gray-300 space-y-1">
                  <span>Preset</span>
                  <select
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1.5 text-sm"
                    value={LLM_PRESETS.find((p) => p.baseUrl && editing.baseUrl.startsWith(p.baseUrl.replace(/\/v1$/, '')))?.id ?? 'custom'}
                    onChange={(e) => {
                      const preset = LLM_PRESETS.find((p) => p.id === e.target.value);
                      if (!preset) return;
                      setEditing({
                        ...editing,
                        label: preset.label,
                        kind: preset.kind as LlmEndpointKind,
                        baseUrl: preset.baseUrl,
                        timeoutMs: preset.defaultTimeoutMs,
                        maxConcurrent: preset.defaultMaxConcurrent,
                        inputPricePer1M: preset.defaultInputPricePer1M,
                        outputPricePer1M: preset.defaultOutputPricePer1M,
                        headers: preset.defaultHeaders,
                      });
                      setHeadersText(preset.defaultHeaders ? Object.entries(preset.defaultHeaders).map(([k, v]) => `${k}: ${v}`).join('\n') : '');
                    }}
                  >
                    {LLM_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </label>

                <label className="text-xs text-gray-300 space-y-1">
                  <span>Label</span>
                  <input
                    type="text"
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1.5 text-sm"
                    value={editing.label}
                    onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                  />
                </label>

                <label className="text-xs text-gray-300 space-y-1 sm:col-span-2">
                  <span>Base URL</span>
                  <input
                    type="text"
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1.5 text-sm"
                    value={editing.baseUrl}
                    onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })}
                    placeholder="https://api.example.com/v1"
                    spellCheck={false}
                  />
                </label>

                <label className="text-xs text-gray-300 space-y-1 sm:col-span-2">
                  <span>
                    API key {isLocalProfile(editing) ? '(optional for local servers)' : ''}{' '}
                    {storedKeyRedacted && <span className="text-emerald-300">· Saved: {storedKeyRedacted}</span>}
                  </span>
                  <div className="flex gap-2">
                    <span className="settings-provider__field flex-1 !mt-0">
                      <LockIcon className="w-3.5 h-3.5" />
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={editingApiKey}
                        onChange={(e) => setEditingApiKey(e.target.value)}
                        placeholder={storedKeyRedacted ? 'Leave blank to keep saved key' : isLocalProfile(editing) ? 'Optional' : 'sk-…'}
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </span>
                    <button type="button" className="edit-text-btn edit-text-btn--outline text-xs" onClick={() => setShowKey((s) => !s)}>
                      {showKey ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </label>

                <label className="text-xs text-gray-300 space-y-1">
                  <span>Timeout (seconds)</span>
                  <input
                    type="number"
                    min={5}
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1.5 text-sm"
                    value={Math.round(editing.timeoutMs / 1000)}
                    onChange={(e) => setEditing({ ...editing, timeoutMs: Math.max(5, Number(e.target.value) || 240) * 1000 })}
                  />
                </label>

                <label className="text-xs text-gray-300 space-y-1">
                  <span>Max concurrent (1–16)</span>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1.5 text-sm"
                    value={editing.maxConcurrent}
                    onChange={(e) => setEditing({ ...editing, maxConcurrent: Math.max(1, Math.min(16, Number(e.target.value) || 2)) })}
                  />
                </label>

                <label className="text-xs text-gray-300 space-y-1">
                  <span>Input price / 1M tokens</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1.5 text-sm"
                    value={editing.inputPricePer1M ?? ''}
                    onChange={(e) => setEditing({ ...editing, inputPricePer1M: e.target.value === '' ? undefined : Number(e.target.value) })}
                    placeholder="0"
                  />
                </label>

                <label className="text-xs text-gray-300 space-y-1">
                  <span>Output price / 1M tokens</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1.5 text-sm"
                    value={editing.outputPricePer1M ?? ''}
                    onChange={(e) => setEditing({ ...editing, outputPricePer1M: e.target.value === '' ? undefined : Number(e.target.value) })}
                    placeholder="0"
                  />
                </label>

                <label className="text-xs text-gray-300 space-y-1">
                  <span>Extra headers (Key: Value per line)</span>
                  <textarea
                    rows={2}
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1 text-xs font-mono"
                    value={headersText}
                    onChange={(e) => setHeadersText(e.target.value)}
                    placeholder="X-Title: AI Movie Studio"
                  />
                </label>

                <label className="text-xs text-gray-300 space-y-1">
                  <span>Query params (key=value per line, e.g. api-version)</span>
                  <textarea
                    rows={2}
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1 text-xs font-mono"
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    placeholder="api-version=2024-10-21"
                  />
                </label>

                <label className="text-xs text-gray-300 space-y-1 sm:col-span-2">
                  <span>Advanced extraBody JSON (optional)</span>
                  <textarea
                    rows={2}
                    className="w-full rounded bg-gray-950 border border-gray-700 px-2 py-1 text-xs font-mono"
                    value={extraBodyText}
                    onChange={(e) => setExtraBodyText(e.target.value)}
                    placeholder='{"reasoning_effort": "medium"}'
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  list={`probe-models-${editing.id}`}
                  className="rounded bg-gray-950 border border-gray-700 px-2 py-1 text-xs w-52"
                  value={probeModel}
                  onChange={(e) => setProbeModel(e.target.value)}
                  placeholder="Model to test / assign"
                />
                <datalist id={`probe-models-${editing.id}`}>
                  {(getCachedModels(editing.id)?.models ?? []).map((m) => (
                    <option key={m.id} value={m.id} />
                  ))}
                </datalist>
                <label className="flex items-center gap-1 text-xs text-gray-300">
                  <input type="checkbox" checked={testTools} onChange={(e) => setTestTools(e.target.checked)} />
                  Test tools
                </label>
                <label className="flex items-center gap-1 text-xs text-gray-300">
                  <input type="checkbox" checked={testVision} onChange={(e) => setTestVision(e.target.checked)} />
                  Test vision
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="edit-text-btn" onClick={handleSaveProfile} disabled={busy}>
                  Save profile
                </button>
                <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={handleFetchModels} disabled={busy}>
                  Fetch models
                </button>
                <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={handleTestConnection} disabled={busy}>
                  {busy ? 'Testing…' : 'Test connection & capabilities'}
                </button>
                <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={handleAssignAll} disabled={busy}>
                  Assign to all text roles
                </button>
              </div>
              {statusMsg && <p className="text-xs text-emerald-300">{statusMsg}</p>}
              {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
            </>
          )}
        </div>
      </div>

      {/* Model slots matrix */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-sm">Model slots</strong>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span>Structured mode:</span>
              <select
                className="rounded bg-gray-950 border border-gray-700 px-2 py-1 text-xs"
                value={settings.structuredMode}
                onChange={(e) =>
                  syncSettings(saveLlmSettings({ ...settings, structuredMode: e.target.value as StructuredOutputMode }))
                }
              >
                <option value="auto">Auto</option>
                <option value="json_schema">JSON Schema</option>
                <option value="json_object">JSON Object</option>
                <option value="prompt-only">Prompt only</option>
                <option value="tool-forced">Tool forced</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span>Embeddings fallback:</span>
              <select
                className="rounded bg-gray-950 border border-gray-700 px-2 py-1 text-xs"
                value={settings.embeddingFallback}
                onChange={(e) =>
                  syncSettings(
                    saveLlmSettings({
                      ...settings,
                      embeddingFallback: e.target.value as LlmSettingsV1['embeddingFallback'],
                    }),
                  )
                }
              >
                <option value="lexical">Lexical BM25 fallback</option>
                <option value="disable-context-embeddings">Disable embeddings</option>
              </select>
            </label>
          </div>
        </div>

        <div className="space-y-1.5">
          {ALL_LLM_SLOTS.map((slot) => {
            const binding = settings.slots[slot];
            const info = SLOT_DESCRIPTIONS[slot];
            const cached = binding ? getCachedModels(binding.profileId)?.models ?? [] : [];
            const isSameAsWriter =
              slot === 'reviewer' &&
              binding &&
              settings.slots.writer &&
              binding.profileId === settings.slots.writer.profileId &&
              binding.model === settings.slots.writer.model;
            return (
              <div key={slot} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center p-2 rounded border border-gray-800 bg-gray-950/40">
                <div className="md:col-span-4">
                  <div className="text-xs font-semibold">{info.label}</div>
                  <div className="text-[11px] text-gray-400">{info.desc}</div>
                  {isSameAsWriter && (
                    <div className="text-[10px] text-amber-300 mt-0.5">
                      Tip: using a separate reviewer model avoids self-praise bias.
                    </div>
                  )}
                </div>
                <div className="md:col-span-3">
                  <select
                    className="w-full rounded bg-gray-900 border border-gray-700 px-2 py-1 text-xs"
                    value={binding?.profileId ?? ''}
                    onChange={(e) => {
                      if (!e.target.value) updateSlot(slot, null);
                      else updateSlot(slot, { profileId: e.target.value, model: binding?.model || getCachedModels(e.target.value)?.models[0]?.id || '' });
                    }}
                  >
                    <option value="">Unassigned (fallback)</option>
                    {settings.profiles.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3">
                  <input
                    type="text"
                    list={`slot-models-${slot}`}
                    className="w-full rounded bg-gray-900 border border-gray-700 px-2 py-1 text-xs"
                    value={binding?.model ?? ''}
                    disabled={!binding?.profileId}
                    onChange={(e) => updateSlot(slot, { model: e.target.value })}
                    placeholder="Model ID"
                  />
                  <datalist id={`slot-models-${slot}`}>
                    {cached.map((m) => (
                      <option key={m.id} value={m.id} />
                    ))}
                  </datalist>
                </div>
                <div className="md:col-span-2">
                  <input
                    type="number"
                    min={2048}
                    className="w-full rounded bg-gray-900 border border-gray-700 px-2 py-1 text-xs"
                    value={binding?.contextWindowTokens ?? ''}
                    disabled={!binding?.profileId}
                    onChange={(e) =>
                      updateSlot(slot, {
                        contextWindowTokens: e.target.value === '' ? undefined : Number(e.target.value),
                      })
                    }
                    placeholder="32768 ctx"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Readiness footer */}
      <div className="p-2.5 rounded border border-gray-700 bg-gray-900/60 text-xs text-gray-300">
        {readiness.summary}
      </div>
    </div>
  );
};

export default LlmModelsSettingsSection;
