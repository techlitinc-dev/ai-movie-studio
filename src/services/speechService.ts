/**
 * Non-Gemini TTS and SFX services:
 * - Speech: ElevenLabs (when key configured) or OpenAI-compatible `/audio/speech` (`speech` slot).
 * - SFX: clear fallback routing (Mirelo SFX requires a video source).
 */

import { isSlotReady, llmRouter } from '../llm';
import type { MediaItem } from '../types';
import { generateSpeechWithElevenLabs } from './elevenLabsService';

const hasElevenLabsKey = (): boolean => {
  try {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('elevenlabs_api_key')?.trim());
  } catch {
    return false;
  }
};

export const generateSpeechWithTTS = async (
  prompt: string,
  multiSpeaker?: { speaker: string; voice: string }[],
): Promise<MediaItem> => {
  const voice = multiSpeaker?.[0]?.voice;

  if (hasElevenLabsKey()) {
    return generateSpeechWithElevenLabs(prompt, { voiceId: voice });
  }

  if (isSlotReady('speech')) {
    const res = await llmRouter.speech({
      input: prompt,
      voice: voice || 'alloy',
      responseFormat: 'mp3',
    });
    const url = `data:${res.contentType || 'audio/mpeg'};base64,${res.base64}`;
    return {
      id: `tts-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      name: `speech_${Date.now()}.mp3`,
      type: 'audio',
      url,
      source: 'generated',
      generatedBy: 'OpenAI-compatible Speech',
      prompt,
    };
  }

  throw new Error(
    'No TTS provider configured. Add an ElevenLabs API key in Settings → Media providers, or configure a Speech model in Settings → LLM models.',
  );
};

export const generateSoundEffect = async (description: string, duration: number): Promise<MediaItem> => {
  throw new Error(
    `Text-only SFX generation ("${description}", ${duration}s) is not available without a dedicated audio endpoint. Use Mirelo SFX (video-to-audio in Sound Lab) or add an audio provider.`,
  );
};
