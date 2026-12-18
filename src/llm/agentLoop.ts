/**
 * OpenAI-compatible tool-calling loop with:
 * - Contiguous read/write barrier scheduling (never reorders reads across a write barrier)
 * - Tool history normalization (ensures every assistant tool_call_id has a matching tool message)
 * - Loop guard (blocks identical repeated tool+args calls >= 3 times)
 * - Serializable human-approval pause/resume state with single-use approval token check
 * - Output bounding (24k chars default)
 */

import { computeContentHash, stableStringify } from '../planning/hash';
import type { ToolDeclaration } from './schema';
import { boundToolResult, DEFAULT_MAX_TOOL_RESULT_CHARS, toOpenAiTools } from './tools';
import type {
  ChatMessage,
  LlmResponse,
  LlmUsage,
  NormalizedToolCall,
  ToolChoice,
  ToolDefinition,
} from './types';

export type ToolExecutorEntry = {
  run: (args: Record<string, unknown>, ctx: { approvalToken?: string; approvedByHuman?: boolean }) => Promise<unknown>;
  kind: 'read' | 'write';
  requiresApproval?: boolean;
  summarizeArgs?: (args: Record<string, unknown>) => string;
};

export type PendingApprovalInfo = {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  argsHash: string;
  summary: string;
  token: string;
};

export type ToolLoopRunState = {
  runId: string;
  messages: ChatMessage[];
  iterations: number;
  seenCallHashes: Record<string, number>;
  consecutiveToolErrors: Record<string, number>;
  consumedApprovalTokens: string[];
  status: 'running' | 'awaiting_approval' | 'completed' | 'cancelled' | 'error';
  pendingToolCall?: NormalizedToolCall;
  pendingApproval?: PendingApprovalInfo;
  queuedRemainingCalls?: NormalizedToolCall[];
  finalText?: string;
  stoppedReason?: 'stop' | 'max_iterations' | 'loop_guard' | 'error_limit' | 'cancelled';
};

export type ToolBatch<T extends { name: string }> = {
  parallel: boolean;
  calls: T[];
};

/**
 * Partitions tool calls into contiguous runs of read-only calls separated by
 * mutating write barriers. Preserves read-your-own-writes semantics while
 * parallelizing adjacent read-only calls.
 */
export const scheduleToolBatches = <T extends { name: string }>(
  toolCalls: T[],
  isMutating: (name: string) => boolean,
): ToolBatch<T>[] => {
  const batches: ToolBatch<T>[] = [];
  let readRun: T[] = [];

  const flushReads = () => {
    if (readRun.length > 0) {
      batches.push({ parallel: readRun.length > 1, calls: readRun });
      readRun = [];
    }
  };

  for (const call of toolCalls) {
    if (isMutating(call.name)) {
      flushReads();
      batches.push({ parallel: false, calls: [call] });
    } else {
      readRun.push(call);
    }
  }
  flushReads();
  return batches;
};

/**
 * Ensures OpenAI tool history invariant: every assistant `tool_calls` batch is
 * immediately followed by matching `role: 'tool'` messages in exact call order,
 * with no duplicates and no orphaned tool messages.
 */
export const normalizeToolHistory = (messages: ChatMessage[]): ChatMessage[] => {
  const out: ChatMessage[] = [];
  let i = 0;

  while (i < messages.length) {
    const msg = messages[i];
    if (msg.role === 'assistant' && msg.tool_calls && msg.tool_calls.length > 0) {
      out.push(msg);
      const expectedIds = msg.tool_calls.map((tc) => tc.id);
      const collected = new Map<string, ChatMessage>();
      let j = i + 1;
      while (j < messages.length && messages[j].role === 'tool') {
        const toolMsg = messages[j] as Extract<ChatMessage, { role: 'tool' }>;
        if (!collected.has(toolMsg.tool_call_id) && expectedIds.includes(toolMsg.tool_call_id)) {
          collected.set(toolMsg.tool_call_id, toolMsg);
        }
        j += 1;
      }
      for (const id of expectedIds) {
        const existing = collected.get(id);
        if (existing) {
          out.push(existing);
        } else {
          out.push({
            role: 'tool',
            tool_call_id: id,
            content: JSON.stringify({ cancelled: true, reason: 'Interrupted before execution.' }),
          });
        }
      }
      i = j;
      continue;
    }

    // Drop orphaned tool messages with no preceding assistant tool_calls message.
    if (msg.role === 'tool') {
      i += 1;
      continue;
    }

    out.push(msg);
    i += 1;
  }

  return out;
};

export const mintApprovalToken = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `apr_${crypto.randomUUID()}`;
  }
  return `apr_${Date.now()}_${Math.random().toString(16).slice(2)}`;
};

export type RunToolLoopOptions = {
  runId: string;
  systemPrompt?: string;
  userPrompt?: string;
  resumeState?: ToolLoopRunState;
  approvalDecision?: {
    token: string;
    argsHash: string;
    approved: boolean;
  };
  toolDeclarations: ToolDeclaration[];
  toolExecutors: Record<string, ToolExecutorEntry>;
  callModel: (opts: {
    messages: ChatMessage[];
    tools?: ToolDefinition[];
    toolChoice?: ToolChoice;
    maxTokens?: number;
    signal?: AbortSignal;
    onDelta?: (delta: string) => void;
  }) => Promise<LlmResponse>;
  maxIterations?: number;
  maxToolResultChars?: number;
  maxConcurrentReads?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  onDelta?: (delta: string) => void;
  onToolEvent?: (event: { phase: 'start' | 'end'; call: NormalizedToolCall; resultPreview?: string }) => void;
};

export type RunToolLoopResult = {
  state: ToolLoopRunState;
  finalText: string;
  usageTotals: LlmUsage;
};

const addUsage = (totals: LlmUsage, u: LlmUsage): void => {
  totals.promptTokens = (totals.promptTokens ?? 0) + (u.promptTokens ?? 0);
  totals.completionTokens = (totals.completionTokens ?? 0) + (u.completionTokens ?? 0);
  totals.totalTokens = (totals.totalTokens ?? 0) + (u.totalTokens ?? 0);
  totals.estimated = totals.estimated || u.estimated;
};

const needsHumanApprovalFromResult = (res: unknown): boolean => {
  return Boolean(res && typeof res === 'object' && (res as { needsHumanApproval?: boolean }).needsHumanApproval === true);
};

export const runToolLoop = async (opts: RunToolLoopOptions): Promise<RunToolLoopResult> => {
  const maxIterations = opts.maxIterations ?? 16;
  const maxToolResultChars = opts.maxToolResultChars ?? DEFAULT_MAX_TOOL_RESULT_CHARS;
  const maxConcurrentReads = Math.max(1, opts.maxConcurrentReads ?? 4);
  const openAiTools = toOpenAiTools(opts.toolDeclarations);
  const usageTotals: LlmUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimated: false };

  let state: ToolLoopRunState;
  if (opts.resumeState) {
    state = JSON.parse(JSON.stringify(opts.resumeState)) as ToolLoopRunState;
    state.status = 'running';
  } else {
    const initialMessages: ChatMessage[] = [];
    if (opts.systemPrompt) initialMessages.push({ role: 'system', content: opts.systemPrompt });
    if (opts.userPrompt) initialMessages.push({ role: 'user', content: opts.userPrompt });
    state = {
      runId: opts.runId,
      messages: initialMessages,
      iterations: 0,
      seenCallHashes: {},
      consecutiveToolErrors: {},
      consumedApprovalTokens: [],
      status: 'running',
    };
  }

  const executeSingleCall = async (
    call: NormalizedToolCall,
    approvedInfo?: { approved: boolean; token?: string },
  ): Promise<{ message: Extract<ChatMessage, { role: 'tool' }>; pause?: PendingApprovalInfo; stopLoopReason?: 'loop_guard' | 'error_limit' }> => {
    if (call.argsParseError) {
      return {
        message: {
          role: 'tool',
          tool_call_id: call.id,
          content: boundToolResult(
            {
              success: false,
              error: 'Malformed JSON arguments',
              details: call.argsParseError,
              hint: 'Return a valid JSON object matching the tool parameter schema.',
            },
            maxToolResultChars,
          ),
        },
      };
    }

    const argsHash = computeContentHash({ name: call.name, args: call.args });
    const count = (state.seenCallHashes[argsHash] ?? 0) + 1;
    state.seenCallHashes[argsHash] = count;
    if (count > 3) {
      return {
        stopLoopReason: 'loop_guard',
        message: {
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify({
            success: false,
            error: 'Loop guard stopped repeated identical tool call.',
          }),
        },
      };
    }
    if (count === 3) {
      return {
        message: {
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify({
            error: 'Loop guard: identical tool call repeated 3 times with same arguments. Change approach or summarize blocker instead of repeating.',
          }),
        },
      };
    }

    const executor = opts.toolExecutors[call.name];
    if (!executor) {
      return {
        message: {
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify({
            success: false,
            error: `Tool "${call.name}" is unavailable. Use available tools only.`,
          }),
        },
      };
    }

    if (approvedInfo && !approvedInfo.approved) {
      return {
        message: {
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify({
            success: false,
            rejectedByUser: true,
            message: 'User declined this action. Do not retry the same action unless the user asks; explain or offer alternatives.',
          }),
        },
      };
    }

    if (executor.requiresApproval && !approvedInfo?.approved) {
      const token = mintApprovalToken();
      return {
        pause: {
          toolCallId: call.id,
          toolName: call.name,
          args: call.args,
          argsHash,
          summary: executor.summarizeArgs ? executor.summarizeArgs(call.args) : `${call.name}(${stableStringify(call.args).slice(0, 140)})`,
          token,
        },
        message: { role: 'tool', tool_call_id: call.id, content: '' },
      };
    }

    opts.onToolEvent?.({ phase: 'start', call });
    try {
      const rawResult = await executor.run(call.args, {
        approvalToken: approvedInfo?.token,
        approvedByHuman: Boolean(approvedInfo?.approved),
      });

      if (!approvedInfo?.approved && needsHumanApprovalFromResult(rawResult)) {
        const token = mintApprovalToken();
        return {
          pause: {
            toolCallId: call.id,
            toolName: call.name,
            args: call.args,
            argsHash,
            summary:
              (rawResult as { summary?: string }).summary ||
              (executor.summarizeArgs ? executor.summarizeArgs(call.args) : call.name),
            token,
          },
          message: { role: 'tool', tool_call_id: call.id, content: '' },
        };
      }

      state.consecutiveToolErrors[call.name] = 0;
      const content = boundToolResult(rawResult, maxToolResultChars);
      opts.onToolEvent?.({ phase: 'end', call, resultPreview: content.slice(0, 200) });
      return {
        message: { role: 'tool', tool_call_id: call.id, content },
      };
    } catch (err) {
      const errCount = (state.consecutiveToolErrors[call.name] ?? 0) + 1;
      state.consecutiveToolErrors[call.name] = errCount;
      const content = boundToolResult(
        { success: false, error: err instanceof Error ? err.message : String(err) },
        maxToolResultChars,
      );
      opts.onToolEvent?.({ phase: 'end', call, resultPreview: content.slice(0, 200) });
      return {
        message: { role: 'tool', tool_call_id: call.id, content },
        ...(errCount >= 4 ? { stopLoopReason: 'error_limit' as const } : {}),
      };
    }
  };

  // Process pending approval resume first before calling the model again.
  if (opts.resumeState && opts.resumeState.pendingApproval && opts.resumeState.pendingToolCall) {
    const pending = opts.resumeState.pendingApproval;
    const decision = opts.approvalDecision;
    if (!decision) {
      throw new Error('Resuming an awaiting_approval loop requires an approvalDecision.');
    }
    if (state.consumedApprovalTokens.includes(decision.token)) {
      throw new Error('Approval token has already been consumed.');
    }
    if (decision.token !== pending.token || decision.argsHash !== pending.argsHash) {
      throw new Error('Invalid approval token or arguments hash mismatch.');
    }
    state.consumedApprovalTokens.push(decision.token);

    const pendingCall = state.pendingToolCall!;
    const remaining = state.queuedRemainingCalls ?? [];
    state.pendingApproval = undefined;
    state.pendingToolCall = undefined;
    state.queuedRemainingCalls = undefined;

    if (!decision.approved) {
      state.messages.push({
        role: 'tool',
        tool_call_id: pendingCall.id,
        content: JSON.stringify({
          success: false,
          rejectedByUser: true,
          message: 'User declined this action. Do not retry the same action unless the user asks.',
        }),
      });
      for (const rem of remaining) {
        state.messages.push({
          role: 'tool',
          tool_call_id: rem.id,
          content: JSON.stringify({ skipped: true, reason: 'Batch declined by user.' }),
        });
      }
    } else {
      const outcome = await executeSingleCall(pendingCall, { approved: true, token: decision.token });
      state.messages.push(outcome.message);
      for (let i = 0; i < remaining.length; i += 1) {
        const rem = remaining[i];
        const nextOut = await executeSingleCall(rem);
        if (nextOut.pause) {
          state.status = 'awaiting_approval';
          state.pendingToolCall = rem;
          state.pendingApproval = nextOut.pause;
          state.queuedRemainingCalls = remaining.slice(i + 1);
          return { state, finalText: '', usageTotals };
        }
        state.messages.push(nextOut.message);
      }
    }
  }

  // Main agent iteration loop.
  for (;;) {
    if (opts.signal?.aborted) {
      state.status = 'cancelled';
      state.stoppedReason = 'cancelled';
      state.messages = normalizeToolHistory(state.messages);
      return { state, finalText: state.finalText || '', usageTotals };
    }

    state.messages = normalizeToolHistory(state.messages);

    if (state.iterations >= maxIterations) {
      const summaryMessages: ChatMessage[] = [
        ...state.messages,
        {
          role: 'user',
          content: 'Maximum tool iterations reached. Provide a concise summary of completed steps and remaining work.',
        },
      ];
      const summaryRes = await opts.callModel({
        messages: summaryMessages,
        maxTokens: opts.maxTokens,
        signal: opts.signal,
        onDelta: opts.onDelta,
      });
      addUsage(usageTotals, summaryRes.usage);
      state.messages.push(summaryRes.message);
      state.status = 'completed';
      state.stoppedReason = 'max_iterations';
      state.finalText = summaryRes.content;
      return { state, finalText: summaryRes.content, usageTotals };
    }

    state.iterations += 1;
    const response = await opts.callModel({
      messages: state.messages,
      tools: openAiTools.length > 0 ? openAiTools : undefined,
      toolChoice: openAiTools.length > 0 ? 'auto' : undefined,
      maxTokens: opts.maxTokens,
      signal: opts.signal,
      onDelta: opts.onDelta,
    });
    addUsage(usageTotals, response.usage);
    state.messages.push(response.message);

    if (!response.toolCalls || response.toolCalls.length === 0) {
      state.status = 'completed';
      state.stoppedReason = 'stop';
      state.finalText = response.content;
      return { state, finalText: response.content, usageTotals };
    }

    const batches = scheduleToolBatches(
      response.toolCalls,
      (name) => (opts.toolExecutors[name]?.kind ?? 'write') === 'write',
    );

    const flatOrder = response.toolCalls;
    let processedCount = 0;

    for (const batch of batches) {
      if (batch.parallel) {
        const results: Array<{ message: Extract<ChatMessage, { role: 'tool' }>; pause?: PendingApprovalInfo; stopLoopReason?: 'loop_guard' | 'error_limit' }> = [];
        for (let start = 0; start < batch.calls.length; start += maxConcurrentReads) {
          const slice = batch.calls.slice(start, start + maxConcurrentReads);
          const chunkResults = await Promise.all(slice.map((call) => executeSingleCall(call)));
          results.push(...chunkResults);
        }
        for (let i = 0; i < results.length; i += 1) {
          const outcome = results[i];
          if (outcome.pause) {
            state.status = 'awaiting_approval';
            state.pendingToolCall = batch.calls[i];
            state.pendingApproval = outcome.pause;
            state.queuedRemainingCalls = flatOrder.slice(processedCount + i + 1);
            return { state, finalText: '', usageTotals };
          }
          state.messages.push(outcome.message);
          if (outcome.stopLoopReason) {
            const rem = flatOrder.slice(processedCount + i + 1);
            for (const r of rem) {
              state.messages.push({
                role: 'tool',
                tool_call_id: r.id,
                content: JSON.stringify({ skipped: true, reason: `Stopped by ${outcome.stopLoopReason}.` }),
              });
            }
            state.status = 'completed';
            state.stoppedReason = outcome.stopLoopReason;
            state.finalText =
              outcome.stopLoopReason === 'loop_guard'
                ? 'Stopped because the model repeated the exact same tool call multiple times without making progress.'
                : 'Stopped because a tool failed repeatedly.';
            return { state, finalText: state.finalText, usageTotals };
          }
        }
        processedCount += batch.calls.length;
      } else {
        for (const call of batch.calls) {
          const outcome = await executeSingleCall(call);
          if (outcome.pause) {
            state.status = 'awaiting_approval';
            state.pendingToolCall = call;
            state.pendingApproval = outcome.pause;
            state.queuedRemainingCalls = flatOrder.slice(processedCount + 1);
            return { state, finalText: '', usageTotals };
          }
          state.messages.push(outcome.message);
          processedCount += 1;
          if (outcome.stopLoopReason) {
            const rem = flatOrder.slice(processedCount);
            for (const r of rem) {
              state.messages.push({
                role: 'tool',
                tool_call_id: r.id,
                content: JSON.stringify({ skipped: true, reason: `Stopped by ${outcome.stopLoopReason}.` }),
              });
            }
            state.status = 'completed';
            state.stoppedReason = outcome.stopLoopReason;
            state.finalText =
              outcome.stopLoopReason === 'loop_guard'
                ? 'Stopped because the model repeated the exact same tool call multiple times without making progress.'
                : 'Stopped because a tool failed repeatedly.';
            return { state, finalText: state.finalText, usageTotals };
          }
        }
      }
    }
  }
};
