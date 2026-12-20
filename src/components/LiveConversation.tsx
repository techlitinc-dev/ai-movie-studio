import React, { useEffect, useRef, useState } from 'react';
import {
  getCapabilityReadiness,
  isTextLlmReady,
  llmRouter,
  runToolLoop,
  type FunctionDeclaration,
  type ToolExecutorEntry,
} from '../llm';
import { isTranscriptionReady, transcribeAudio } from '../services/audioTranscriptionService';
import { generateSpeechWithTTS } from '../services/speechService';
import { AudioIcon } from './icons';

interface LiveConversationProps {
  apiKeyReady: boolean;
  onClose: () => void;
  directorTools?: FunctionDeclaration[];
  directorToolExecutor?: { [key: string]: Function };
  systemInstruction?: string;
}

const LiveConversation: React.FC<LiveConversationProps> = ({
  onClose,
  directorTools = [],
  directorToolExecutor = {},
  systemInstruction,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [lastUser, setLastUser] = useState('');
  const [lastModel, setLastModel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const llmReady = isTextLlmReady();
  const sttReady = isTranscriptionReady();
  const readiness = getCapabilityReadiness();

  const stopPlaybackAndStreams = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
  };

  useEffect(() => () => stopPlaybackAndStreams(), []);

  const speakReply = async (text: string) => {
    if (!text.trim()) return;
    if (readiness.speech !== 'none') {
      try {
        const item = await generateSpeechWithTTS(text);
        if (item.url) {
          const audio = new Audio(item.url);
          audioRef.current = audio;
          await audio.play();
          return;
        }
      } catch {
        /* fall back to browser speech synthesis */
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(text);
      window.speechSynthesis.speak(utter);
    }
  };

  const runTurn = async (utterance: string) => {
    const clean = utterance.trim();
    if (!clean) return;
    if (!isTextLlmReady()) {
      setError('Configure an OpenAI-compatible LLM in Settings → LLM models to use voice/text commands.');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsBusy(true);
    setError(null);
    setLastUser(clean);
    setHistory((prev) => [...prev.slice(-12), `You: ${clean}`]);

    const executors: Record<string, ToolExecutorEntry> = {};
    for (const [name, fn] of Object.entries(directorToolExecutor)) {
      if (typeof fn === 'function') {
        executors[name] = {
          kind: 'write',
          run: async (args) => await fn(args),
        };
      }
    }

    try {
      const res = await runToolLoop({
        runId: `live-${Date.now()}`,
        systemPrompt: `${systemInstruction || 'You are a helpful AI film director assistant.'}\nReply in one or two short spoken sentences.`,
        userPrompt: clean,
        toolDeclarations: directorTools,
        toolExecutors: executors,
        maxIterations: 8,
        signal: controller.signal,
        onToolEvent: (ev) => {
          setActiveTool(ev.phase === 'start' ? ev.call.name : null);
        },
        callModel: async (callOpts) =>
          llmRouter.chat({
            slot: 'agent',
            messages: callOpts.messages,
            tools: callOpts.tools,
            toolChoice: callOpts.toolChoice,
            maxTokens: 600,
            priority: 'interactive',
            signal: callOpts.signal,
          }),
      });
      const reply = res.finalText.trim() || 'Done.';
      setLastModel(reply);
      setHistory((prev) => [...prev.slice(-12), `Assistant: ${reply}`]);
      await speakReply(reply);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setActiveTool(null);
      setIsBusy(false);
    }
  };

  const handleToggleRecord = async () => {
    if (isRecording) {
      recorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    if (!sttReady) {
      setError('No transcription endpoint configured. Assign a Transcription model in Settings → LLM models, or type a command below.');
      return;
    }
    try {
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size === 0) return;
        setIsBusy(true);
        try {
          const arrayBuf = await blob.arrayBuffer();
          const bytes = new Uint8Array(arrayBuf);
          let binary = '';
          for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
          const base64 = btoa(binary);
          const transcript = await transcribeAudio({ base64, mimeType: blob.type || 'audio/webm' });
          await runTurn(transcript);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
          setIsBusy(false);
        }
      };

      recorder.start();
      setIsRecording(true);
    } catch (err) {
      setError(`Microphone error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = textInput.trim();
    if (!val) return;
    setTextInput('');
    await runTurn(val);
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
      <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-lg p-5 space-y-4 text-gray-100 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AudioIcon className="w-5 h-5 text-indigo-400" />
            <h3 className="text-lg font-semibold">Voice &amp; Command Assistant</h3>
          </div>
          <button
            type="button"
            className="text-sm text-gray-400 hover:text-white px-2 py-1"
            onClick={() => {
              stopPlaybackAndStreams();
              onClose();
            }}
          >
            Close
          </button>
        </div>

        {!llmReady && (
          <div className="p-2.5 rounded border border-amber-500/40 bg-amber-500/10 text-xs text-amber-200">
            Configure an OpenAI-compatible LLM in Settings → LLM models to enable voice and text commands.
          </div>
        )}

        <div className="min-h-[160px] max-h-[260px] overflow-y-auto rounded-lg bg-gray-950/70 border border-gray-800 p-3 space-y-1.5 text-sm">
          {history.length === 0 ? (
            <p className="text-gray-500 text-xs">
              {sttReady
                ? 'Press Hold/Record to speak a command, or type below.'
                : 'Type a command below (assign a Transcription endpoint in Settings → LLM models for microphone input).'}
            </p>
          ) : (
            history.map((line, i) => (
              <div key={i} className={line.startsWith('You:') ? 'text-indigo-200' : 'text-gray-200'}>
                {line}
              </div>
            ))
          )}
          {activeTool && <div className="text-xs text-amber-300">Running tool: {activeTool}…</div>}
        </div>

        {lastUser && lastModel && <div className="sr-only">{lastUser} {lastModel}</div>}
        {error && <div className="text-xs text-red-400">{error}</div>}

        <form onSubmit={handleTextSubmit} className="flex gap-2">
          <input
            type="text"
            className="flex-1 rounded-lg bg-gray-950 border border-gray-700 px-3 py-2 text-sm text-gray-100"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Type a director or timeline command…"
            disabled={isBusy}
          />
          <button
            type="submit"
            className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-sm font-medium disabled:opacity-50"
            disabled={isBusy || !textInput.trim() || !llmReady}
          >
            Send
          </button>
        </form>

        <div className="flex items-center justify-between pt-1">
          <span className="text-[11px] text-gray-400">
            STT: {sttReady ? 'Ready' : 'Not configured'} · TTS: {readiness.speech === 'none' ? 'Browser speech' : readiness.speech}
          </span>
          <button
            type="button"
            onClick={handleToggleRecord}
            disabled={isBusy && !isRecording}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              isRecording ? 'bg-red-600 hover:bg-red-500' : 'bg-gray-800 hover:bg-gray-700 border border-gray-600'
            }`}
          >
            {isRecording ? 'Stop & Send' : sttReady ? 'Speak Command' : 'Mic (Needs STT)'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default LiveConversation;
