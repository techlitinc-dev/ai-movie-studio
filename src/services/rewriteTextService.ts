/**
 * Prompt moderation compliance rewriting via OpenAI-compatible fast slot.
 */

import { generateTextWithLlm } from './textGenerationService';

export const rewritePromptForModeration = async (prompt: string, reason: string): Promise<string> => {
  const text = await generateTextWithLlm(
    `Original prompt:\n${prompt}\n\nModeration reason:\n${reason}\n\nRewrite the prompt to remain visually cinematic and compliant with content policies while preserving the scene's intent, composition, and mood. Return ONLY the rewritten prompt text.`,
    {
      slot: 'fast',
      systemPrompt: 'You are a careful film prompt editor rewriting wording for policy compliance without altering core cinematic composition or mood.',
      temperature: 0.3,
      maxTokens: 1200,
      taskLabel: 'rewrite-prompt-moderation',
    },
  );
  return text.trim() || prompt;
};
