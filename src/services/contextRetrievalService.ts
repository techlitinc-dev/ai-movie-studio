/**
 * Provider-neutral context retrieval and continuity review.
 * Provider-neutral context retrieval using OpenAI-compatible /embeddings + BM25 lexical fallback.
 */

import { cosineSimilarity, getCapabilityReadiness, isSlotReady, llmRouter, rankBm25 } from '../llm';
import { reviewShotVisualContinuity } from './reviewTextService';

export const isContextRetrievalConfigured = (): boolean => {
  const r = getCapabilityReadiness();
  return r.embedding !== 'disabled' || r.text;
};

export const isGeminiEmbedding2Configured = isContextRetrievalConfigured;

export type RetrievalCandidate = {
  id: string;
  label: string;
  text: string;
  category?: string;
  tags?: string[];
};

export const rankContextCandidates = async <T extends RetrievalCandidate>(
  query: string,
  candidates: T[],
  topK = 8,
): Promise<Array<{ item: T; score: number; method: 'embeddings' | 'bm25' }>> => {
  if (candidates.length === 0) return [];

  if (isSlotReady('embedding')) {
    try {
      const vectors = await llmRouter.embed([query, ...candidates.map((c) => c.text)]);
      const queryVec = vectors[0];
      if (queryVec && queryVec.length > 0) {
        const scored = candidates.map((item, idx) => {
          const vec = vectors[idx + 1];
          const sim = vec && vec.length === queryVec.length ? cosineSimilarity(queryVec, vec) : 0;
          const exactBoost = item.label && query.toLowerCase().includes(item.label.toLowerCase()) ? 0.08 : 0;
          return { item, score: sim + exactBoost, method: 'embeddings' as const };
        });
        return scored.sort((a, b) => b.score - a.score).slice(0, topK);
      }
    } catch {
      /* gracefully fall back to BM25 lexical */
    }
  }

  return rankBm25(query, candidates, (c) => `${c.label} ${c.text} ${(c.tags ?? []).join(' ')}`)
    .slice(0, topK)
    .map((r) => ({ item: r.item, score: r.score, method: 'bm25' as const }));
};

export const suggestContextForShot = async (payload: any): Promise<any> => {
  const query = String(payload?.shotPrompt || payload?.prompt || payload?.description || '');
  const rawRefs: any[] = Array.isArray(payload?.references) ? payload.references : [];
  const rawMoodboard: any[] = Array.isArray(payload?.moodboardItems) ? payload.moodboardItems : [];

  const pool: RetrievalCandidate[] = [
    ...rawRefs.map((r) => ({
      id: String(r.id || r.name),
      label: String(r.name || ''),
      text: `${r.type || ''} ${r.description || ''} ${r.prompt || ''}`,
      category: 'reference',
    })),
    ...rawMoodboard.map((m) => ({
      id: String(m.id || m.label || ''),
      label: String(m.label || m.name || ''),
      text: `${m.categoryId || ''} ${m.analysisNotes || m.notes || m.description || ''}`,
      category: 'moodboard',
    })),
  ].filter((c) => c.id);

  const ranked = await rankContextCandidates(query, pool, payload?.limit ?? 8);
  return {
    suggestions: ranked.map((r) => ({
      id: r.item.id,
      label: r.item.label,
      category: r.item.category,
      score: r.score,
      method: r.method,
    })),
    referenceIds: ranked.filter((r) => r.item.category === 'reference').map((r) => r.item.id),
    moodboardIds: ranked.filter((r) => r.item.category === 'moodboard').map((r) => r.item.id),
  };
};

export const suggestFilmingContextForShot = async (payload: any): Promise<any> => {
  return suggestContextForShot(payload);
};

export const reviewRenderedShotContinuity = async (payload: any): Promise<any> => {
  return reviewShotVisualContinuity(payload);
};

export const suggestGeminiContextForShot = suggestContextForShot;
export const suggestGeminiFilmingContextForShot = suggestFilmingContextForShot;
export const reviewGeminiContinuityForRenderedShots = reviewRenderedShotContinuity;
