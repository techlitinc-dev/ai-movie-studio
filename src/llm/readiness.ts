/**
 * Capability-based readiness checks replacing fuzzy Gemini/media key conflation.
 */

import { getModelCapabilities } from './capabilities';
import { getLlmSettings, getProfileApiKey, requiresApiKey, type StorageLike } from './settings';
import type { LlmProfile, LlmSettingsV1, LlmSlot, ModelSlotBinding } from './types';

/** Cross-slot fallback order per Section 11.3. */
export const SLOT_FALLBACK_ORDER: Record<LlmSlot, LlmSlot[]> = {
  planner: ['planner', 'writer', 'agent'],
  writer: ['writer', 'planner', 'agent'],
  reviewer: ['reviewer', 'writer', 'planner'],
  fast: ['fast', 'planner', 'writer'],
  agent: ['agent', 'planner', 'writer'],
  vision: ['vision', 'reviewer', 'planner'],
  embedding: ['embedding'],
  transcription: ['transcription'],
  speech: ['speech'],
};

const isBindingRunnable = (
  binding: ModelSlotBinding | null | undefined,
  profiles: LlmProfile[],
  storage?: StorageLike,
): { profile: LlmProfile; model: string; binding: ModelSlotBinding } | null => {
  if (!binding || !binding.profileId || !binding.model.trim()) return null;
  const profile = profiles.find((p) => p.id === binding.profileId);
  if (!profile || !profile.enabled || !profile.baseUrl.trim()) return null;
  const apiKey = getProfileApiKey(profile.id, storage);
  if (requiresApiKey(profile) && !apiKey) return null;
  return { profile, model: binding.model.trim(), binding };
};

export type ResolvedSlotTarget = {
  slot: LlmSlot;
  resolvedFromSlot: LlmSlot;
  profile: LlmProfile;
  model: string;
  binding: ModelSlotBinding;
  selfReviewFallback?: boolean;
  warning?: string;
};

export const resolveSlotTarget = (
  slot: LlmSlot,
  settings?: LlmSettingsV1,
  storage?: StorageLike,
): ResolvedSlotTarget | null => {
  const cfg = settings ?? getLlmSettings(storage);
  const candidates = SLOT_FALLBACK_ORDER[slot] ?? [slot];

  for (const candidateSlot of candidates) {
    const found = isBindingRunnable(cfg.slots[candidateSlot], cfg.profiles, storage);
    if (!found) continue;

    if (slot === 'vision') {
      const caps = getModelCapabilities(found.profile, found.model, storage);
      if (candidateSlot !== 'vision' && caps.supportsVision !== true) {
        continue;
      }
      if (caps.supportsVision === false) continue;
    }

    if (slot === 'agent') {
      const caps = getModelCapabilities(found.profile, found.model, storage);
      if (candidateSlot !== 'agent' && caps.supportsTools === false) {
        continue;
      }
    }

    const writerTarget = cfg.slots.writer;
    const selfReviewFallback =
      slot === 'reviewer' &&
      Boolean(writerTarget && writerTarget.profileId === found.profile.id && writerTarget.model === found.model);

    return {
      slot,
      resolvedFromSlot: candidateSlot,
      profile: found.profile,
      model: found.model,
      binding: found.binding,
      ...(selfReviewFallback ? { selfReviewFallback: true } : {}),
    };
  }

  // Convenience single-model fallback: if only `fast` is configured, allow text roles to use it.
  if (slot === 'planner' || slot === 'writer' || slot === 'reviewer' || slot === 'agent') {
    const fast = isBindingRunnable(cfg.slots.fast, cfg.profiles, storage);
    if (fast) {
      return {
        slot,
        resolvedFromSlot: 'fast',
        profile: fast.profile,
        model: fast.model,
        binding: fast.binding,
        warning: `Using "fast" slot model (${fast.model}) as fallback for "${slot}".`,
      };
    }
  }

  return null;
};

export const isSlotReady = (
  slot: LlmSlot,
  settings?: LlmSettingsV1,
  storage?: StorageLike,
): boolean => {
  return resolveSlotTarget(slot, settings, storage) !== null;
};

export const isTextLlmReady = (
  settings?: LlmSettingsV1,
  storage?: StorageLike,
): boolean => {
  return isSlotReady('planner', settings, storage) || isSlotReady('writer', settings, storage) || isSlotReady('fast', settings, storage);
};

export const hasAnyLlmConfigured = (
  settings?: LlmSettingsV1,
  storage?: StorageLike,
): boolean => {
  const cfg = settings ?? getLlmSettings(storage);
  return cfg.profiles.length > 0 && isTextLlmReady(cfg, storage);
};

const hasElevenLabsKey = (storage?: StorageLike): boolean => {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    return Boolean(s?.getItem('elevenlabs_api_key')?.trim());
  } catch {
    return false;
  }
};

export type CapabilityReadiness = {
  text: boolean;
  planner: boolean;
  writer: boolean;
  reviewer: boolean;
  fast: boolean;
  agent: boolean;
  vision: boolean;
  embedding: 'endpoint' | 'lexical' | 'disabled';
  transcription: boolean;
  speech: 'openai-speech' | 'elevenlabs' | 'none';
  summary: string;
  activePlannerLabel: string | null;
  activeWriterLabel: string | null;
  activeAgentLabel: string | null;
};

export const getCapabilityReadiness = (
  settings?: LlmSettingsV1,
  storage?: StorageLike,
): CapabilityReadiness => {
  const cfg = settings ?? getLlmSettings(storage);
  const plannerTarget = resolveSlotTarget('planner', cfg, storage);
  const writerTarget = resolveSlotTarget('writer', cfg, storage);
  const reviewerTarget = resolveSlotTarget('reviewer', cfg, storage);
  const fastTarget = resolveSlotTarget('fast', cfg, storage);
  const agentTarget = resolveSlotTarget('agent', cfg, storage);
  const visionTarget = resolveSlotTarget('vision', cfg, storage);
  const embedTarget = resolveSlotTarget('embedding', cfg, storage);
  const sttTarget = resolveSlotTarget('transcription', cfg, storage);
  const speechTarget = resolveSlotTarget('speech', cfg, storage);

  const text = Boolean(plannerTarget || writerTarget || fastTarget);
  const embedding: CapabilityReadiness['embedding'] = embedTarget
    ? 'endpoint'
    : cfg.embeddingFallback === 'lexical'
      ? 'lexical'
      : 'disabled';
  const speech: CapabilityReadiness['speech'] = speechTarget
    ? 'openai-speech'
    : hasElevenLabsKey(storage)
      ? 'elevenlabs'
      : 'none';

  const parts: string[] = [];
  if (text && plannerTarget) {
    parts.push(`Text LLM: Ready (${plannerTarget.profile.label}: ${plannerTarget.model})`);
  } else {
    parts.push('Text LLM: Not configured');
  }
  if (visionTarget) parts.push(`Vision: Ready (${visionTarget.model})`);
  parts.push(
    embedding === 'endpoint'
      ? 'Embeddings: Ready'
      : embedding === 'lexical'
        ? 'Embeddings: Lexical fallback'
        : 'Embeddings: Disabled',
  );
  parts.push(sttTarget ? 'Transcription: Ready' : 'Transcription: Not configured');

  return {
    text,
    planner: Boolean(plannerTarget),
    writer: Boolean(writerTarget),
    reviewer: Boolean(reviewerTarget),
    fast: Boolean(fastTarget),
    agent: Boolean(agentTarget),
    vision: Boolean(visionTarget),
    embedding,
    transcription: Boolean(sttTarget),
    speech,
    summary: parts.join(' · '),
    activePlannerLabel: plannerTarget ? `${plannerTarget.profile.label}: ${plannerTarget.model}` : null,
    activeWriterLabel: writerTarget ? `${writerTarget.profile.label}: ${writerTarget.model}` : null,
    activeAgentLabel: agentTarget ? `${agentTarget.profile.label}: ${agentTarget.model}` : null,
  };
};
