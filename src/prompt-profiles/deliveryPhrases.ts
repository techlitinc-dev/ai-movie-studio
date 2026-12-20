/**
 * Deterministic delivery phrase compiler turning LineDelivery + DialogueChannel
 * into concise MiniMax H3 / video prose placed strictly OUTSIDE <d> tags.
 */

import { NONVERBAL_AUDIO_PHRASES } from '../planning/actingRules';
import type { DialogueChannel, LineDelivery } from '../planning/types';

const stripLeadingArticle = (text: string): string =>
  String(text ?? '').trim().replace(/^(?:a|an)\s+/i, '').trim();

const sanitizeEmphasisWord = (word: string): string =>
  String(word ?? '').replace(/[<>[\]\r\n]/g, '').trim();

export const compileDeliveryLeadIn = (opts: {
  speakerLabel: string;
  speakerIdTag: string; // e.g. '(S1)'
  channel?: DialogueChannel;
  delivery?: LineDelivery;
  voicePromptLock?: string;
  part?: 'full' | 'part-start' | 'part-middle' | 'part-end';
}): string => {
  const channel = opts.channel ?? 'spoken-on-camera';
  const delivery = opts.delivery;
  const vol = delivery?.volume ?? 'conversational';
  const isVo = channel === 'voiceover-V.O.' || channel === 'narration' || channel === 'inner-thought';

  const voiceClean = stripLeadingArticle(opts.voicePromptLock || delivery?.voiceQuality || '');
  const voiceClause = voiceClean ? ` with a ${voiceClean}` : '';

  const beforeNonVerbal = delivery?.nonVerbals?.find((nv) => nv.position === 'before');
  const nvPhrase = beforeNonVerbal ? NONVERBAL_AUDIO_PHRASES[beforeNonVerbal.type.toLowerCase()] : undefined;
  const preAction = nvPhrase ? `lets out a ${nvPhrase}, then ` : '';

  let verb = 'says';
  if (isVo) {
    verb = 'says in an off-screen voiceover';
  } else if (channel === 'sung-lyric') {
    verb = 'sings';
  } else if (vol === 'whisper-unvoiced') {
    verb = 'whispers barely audibly';
  } else if (vol === 'whisper-voiced') {
    verb = 'whispers';
  } else if (vol === 'low-intimate') {
    verb = 'says very quietly';
  } else if (vol === 'firm-projected') {
    verb = 'says firmly with clear projection';
  } else if (vol === 'loud-raised') {
    verb = 'says loudly with raised voice';
  } else if (vol === 'shout') {
    verb = 'shouts';
  }

  const mods: string[] = [];
  if (channel === 'offscreen-present-O.S.') mods.push('off-screen');
  if (channel === 'inner-thought') mods.push('as an intimate inner thought');
  if (channel === 'radio-walkie') mods.push('over the compressed radio filter');
  if (channel === 'intercom') mods.push('through the wall intercom speaker');
  if (channel === 'tv-screen') mods.push('from the television speaker');
  if (channel === 'voicemail-recorded') mods.push('on the voicemail recording');
  if (channel === 'memory-echo') mods.push('in a distant echoing memory voice');

  if (delivery?.pace === 'very-slow') mods.push('at a very slow pace');
  else if (delivery?.pace === 'slow') mods.push('slowly and measured');
  else if (delivery?.pace === 'measured') mods.push('at a measured pace');
  else if (delivery?.pace === 'quick') mods.push('quickly');
  else if (delivery?.pace === 'rushed-breathless') mods.push('in a rushed breathless stream');

  if (delivery?.pitchDirection === 'rising-end') mods.push('with a slight rise at the end');
  else if (delivery?.pitchDirection === 'dropping-end') mods.push('dropping pitch at the end');
  else if (delivery?.pitchDirection === 'flat-deadpan') mods.push('in a flat deadpan tone');
  else if (delivery?.pitchDirection === 'lilting') mods.push('with a lilting rhythm');

  if (delivery?.vocalCondition === 'hoarse-after-crying') mods.push('in a hoarse voice tight from crying');
  else if (delivery?.vocalCondition === 'hoarse-after-shouting') mods.push('with a voice hoarse from shouting');
  else if (delivery?.vocalCondition === 'nasal-congested') mods.push('with slight nasal congestion');
  else if (delivery?.vocalCondition === 'out-of-breath') mods.push('slightly out of breath');

  const emphasis = (delivery?.emphasisWords ?? []).slice(0, 2).map(sanitizeEmphasisWord).filter(Boolean);
  if (emphasis.length === 1) mods.push(`stressing the word "${emphasis[0]}"`);
  else if (emphasis.length === 2) mods.push(`stressing the words "${emphasis[0]}" and "${emphasis[1]}"`);

  if (opts.part === 'part-end') {
    mods.push('continuing the same sentence without restarting earlier words');
  }

  const modStr = mods.length > 0 ? `, ${mods.join(', ')}` : '';
  return `${opts.speakerLabel} ${opts.speakerIdTag} ${preAction}${verb}${voiceClause}${modStr}:`;
};

export const compilePostDialogueClause = (opts: {
  speakerLabel: string;
  channel?: DialogueChannel;
  part?: 'full' | 'part-start' | 'part-middle' | 'part-end';
}): string => {
  const channel = opts.channel ?? 'spoken-on-camera';
  const isVo = channel === 'voiceover-V.O.' || channel === 'narration' || channel === 'inner-thought';
  if (isVo) return ' while their lips remain completely closed.';
  if (opts.part === 'part-start' || opts.part === 'part-middle') {
    return ' continuing across the cut without restarting the sentence.';
  }
  return ` ${opts.speakerLabel}'s mouth closes immediately after the final word.`;
};
