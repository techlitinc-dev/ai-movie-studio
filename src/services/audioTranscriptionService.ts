/**
 * Audio/video speech-to-text via OpenAI-compatible `/audio/transcriptions`.
 * Never falls back to a chat LLM to invent transcripts.
 */

import { isSlotReady, llmRouter } from '../llm';

export type WordTiming = {
  word: string;
  text: string;
  start: number;
  end: number;
  approximateWordTimings?: boolean;
};

export type TranscriptWithTimings = {
  text: string;
  transcript: string;
  language?: string;
  duration?: number;
  segments?: Array<{ start: number; end: number; text: string }>;
  words: WordTiming[];
  approximateWordTimings: boolean;
};

const extFromMime = (mimeType: string): string => {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('m4a') || lower.includes('mp4')) return 'm4a';
  if (lower.includes('webm')) return 'webm';
  return 'mp3';
};

export const isTranscriptionReady = (): boolean => isSlotReady('transcription');

const ensureTranscriptionReady = (): void => {
  if (!isTranscriptionReady()) {
    throw new Error(
      'No transcription model is configured. Open Settings → LLM models and assign a Transcription endpoint (OpenAI-compatible /audio/transcriptions).',
    );
  }
};

/** Evenly interpolates word timings within each segment proportional to character length. */
export const interpolateWordsFromSegments = (
  segments: Array<{ start: number; end: number; text: string }>,
): WordTiming[] => {
  const words: WordTiming[] = [];
  for (const seg of segments) {
    const tokens = seg.text.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const totalChars = Math.max(1, tokens.reduce((sum, t) => sum + t.length, 0));
    const span = Math.max(0.05, seg.end - seg.start);
    let cursor = seg.start;
    for (const token of tokens) {
      const dur = (token.length / totalChars) * span;
      words.push({
        word: token,
        text: token,
        start: Number(cursor.toFixed(3)),
        end: Number((cursor + dur).toFixed(3)),
        approximateWordTimings: true,
      });
      cursor += dur;
    }
  }
  return words;
};

export const transcribeAudio = async (audio: { base64: string; mimeType: string }): Promise<string> => {
  ensureTranscriptionReady();
  const ext = extFromMime(audio.mimeType);
  const res = await llmRouter.transcribe({
    audioBase64: audio.base64,
    filename: `audio.${ext}`,
    contentType: audio.mimeType || 'audio/mpeg',
    responseFormat: 'json',
  });
  return res.text;
};

const blobToBase64 = async (blob: Blob): Promise<string> => {
  const arrayBuf = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

export const transcribeVideo = async (video: File | string): Promise<string> => {
  ensureTranscriptionReady();
  if (typeof video === 'string') {
    const resp = await fetch(video);
    const blob = await resp.blob();
    const base64 = await blobToBase64(blob);
    return transcribeAudio({ base64, mimeType: blob.type || 'audio/mpeg' });
  }
  const base64 = await blobToBase64(video);
  return transcribeAudio({ base64, mimeType: video.type || 'video/mp4' });
};

export const transcribeAudioWithWordTimings = async (
  audio: { base64: string; mimeType: string },
  opts: { language?: string; prompt?: string } = {},
): Promise<TranscriptWithTimings> => {
  ensureTranscriptionReady();
  const ext = extFromMime(audio.mimeType);
  const res = await llmRouter.transcribe({
    audioBase64: audio.base64,
    filename: `audio.${ext}`,
    contentType: audio.mimeType || 'audio/mpeg',
    language: opts.language,
    prompt: opts.prompt,
    responseFormat: 'verbose_json',
    timestampGranularities: ['segment', 'word'],
  });

  if (Array.isArray(res.words) && res.words.length > 0) {
    return {
      text: res.text,
      transcript: res.text,
      language: res.language,
      duration: res.duration,
      segments: res.segments,
      words: res.words.map((w) => ({ word: w.word, text: w.word, start: w.start, end: w.end, approximateWordTimings: false })),
      approximateWordTimings: false,
    };
  }

  const segments = Array.isArray(res.segments) ? res.segments : [];
  const words = interpolateWordsFromSegments(segments);
  return {
    text: res.text,
    transcript: res.text,
    language: res.language,
    duration: res.duration,
    segments,
    words,
    approximateWordTimings: true,
  };
};
