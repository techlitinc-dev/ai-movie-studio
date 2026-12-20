/**
 * OpenAI-compatible embeddings client + cosine similarity + Unicode/CJK-aware BM25 lexical fallback.
 */

import { embed } from './client';
import type { LlmProfile } from './types';

export const cosineSimilarity = (a: number[], b: number[]): number => {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
};

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

/**
 * Tokenizes Unicode text into lowercase words plus CJK character bigrams so
 * Chinese/Japanese/Korean queries match cleanly in lexical BM25 fallback.
 */
export const tokenizeForLexical = (text: string): string[] => {
  const input = String(text ?? '').toLowerCase().normalize('NFKC');
  const tokens: string[] = [];

  if (typeof Intl !== 'undefined' && typeof (Intl as any).Segmenter === 'function') {
    const segmenter = new (Intl as any).Segmenter(undefined, { granularity: 'word' });
    for (const seg of segmenter.segment(input)) {
      if (seg.isWordLike) {
        const word = String(seg.segment).trim();
        if (word) tokens.push(word);
      }
    }
  } else {
    const matches = input.match(/[\p{L}\p{N}_]+/gu) ?? [];
    tokens.push(...matches);
  }

  // Add CJK bigrams for reliable substring recall across segmented/unsegmented CJK.
  let cjkRun = '';
  const flushCjk = () => {
    if (cjkRun.length === 1) {
      tokens.push(cjkRun);
    } else if (cjkRun.length >= 2) {
      for (let i = 0; i < cjkRun.length - 1; i += 1) {
        tokens.push(cjkRun.slice(i, i + 2));
      }
    }
    cjkRun = '';
  };
  for (const ch of input) {
    if (CJK_RE.test(ch)) {
      cjkRun += ch;
    } else if (cjkRun) {
      flushCjk();
    }
  }
  if (cjkRun) flushCjk();

  return tokens;
};

export type RankedDocument<T> = {
  item: T;
  score: number;
  index: number;
};

/**
 * Ranks documents against query using BM25 (k1=1.2, b=0.75).
 */
export const rankBm25 = <T>(
  query: string,
  documents: T[],
  getText: (doc: T) => string,
): RankedDocument<T>[] => {
  const queryTokens = tokenizeForLexical(query);
  if (queryTokens.length === 0 || documents.length === 0) {
    return documents.map((item, index) => ({ item, score: 0, index }));
  }

  const docTokenLists = documents.map((doc) => tokenizeForLexical(getText(doc)));
  const docLengths = docTokenLists.map((t) => t.length);
  const avgDocLen = docLengths.reduce((a, b) => a + b, 0) / Math.max(1, documents.length);

  const uniqueQuery = Array.from(new Set(queryTokens));
  const df = new Map<string, number>();
  for (const qt of uniqueQuery) {
    let count = 0;
    for (const tokens of docTokenLists) {
      if (tokens.includes(qt)) count += 1;
    }
    df.set(qt, count);
  }

  const k1 = 1.2;
  const b = 0.75;
  const N = documents.length;

  const ranked = documents.map((item, index) => {
    const tokens = docTokenLists[index];
    const dl = docLengths[index];
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

    let score = 0;
    for (const qt of uniqueQuery) {
      const freq = tf.get(qt) ?? 0;
      if (freq === 0) continue;
      const docFreq = df.get(qt) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const denom = freq + k1 * (1 - b + b * (dl / Math.max(1, avgDocLen)));
      score += idf * ((freq * (k1 + 1)) / denom);
    }
    return { item, score, index };
  });

  return ranked.sort((a, b) => b.score - a.score || a.index - b.index);
};

export const embedTexts = async (
  profile: LlmProfile,
  opts: {
    apiKey?: string;
    model: string;
    texts: string[];
    fetchFn?: typeof fetch;
    signal?: AbortSignal;
    timeoutMs?: number;
  },
): Promise<number[][]> => {
  return embed(profile, {
    apiKey: opts.apiKey,
    model: opts.model,
    input: opts.texts,
    fetchFn: opts.fetchFn,
    signal: opts.signal,
    timeoutMs: opts.timeoutMs,
  });
};
