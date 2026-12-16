import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ReactFlow, {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlowProvider,
  type Node,
  type NodeProps,
} from 'reactflow';
import 'reactflow/dist/style.css';

import {
  extractWorkflowSettings,
  hashWorkflow,
  listWorkflowWidgets,
  parseComfyWorkflow,
  reviewComfyWorkflow,
  toReactFlowElements,
  type ComfyRenderTarget,
  type ComfyWorkflowKind,
  type SavedComfyWorkflow,
  type WorkflowWidget,
} from '../../services/comfyWorkflow';
import {
  deleteComfyWorkflow,
  getComfyWorkflow,
  listComfyWorkflows,
  saveComfyWorkflow,
} from '../../services/comfyWorkflowStore';

type ComfyNodeData = {
  label: string;
  classType: string;
  summary: string;
  isOutput: boolean;
};

const ComfyNodeCard: React.FC<NodeProps<ComfyNodeData>> = ({ data, selected }) => (
  <div className={`px-3 py-2 rounded-md border text-left min-w-[200px] max-w-[260px] bg-[#1e1f24] ${selected ? 'border-indigo-400' : data.isOutput ? 'border-emerald-500/60' : 'border-gray-700'}`}>
    <Handle type="target" position={Position.Left} className="!bg-indigo-400 !w-2 !h-2" />
    <div className="text-[11px] font-semibold text-gray-100 truncate">{data.label}</div>
    <div className="text-[9px] uppercase tracking-wide text-indigo-300/80">{data.classType}</div>
    {data.summary ? <div className="text-[10px] text-gray-400 mt-1 break-words line-clamp-2">{data.summary}</div> : null}
    <Handle type="source" position={Position.Right} className="!bg-indigo-400 !w-2 !h-2" />
  </div>
);

const nodeTypes = { comfyNode: ComfyNodeCard };

export type WorkflowGraphModalProps = {
  open: boolean;
  initialWorkflowId?: string | null;
  onClose: () => void;
  onSaved?: (workflow: SavedComfyWorkflow) => void;
};

const emptyDraft = () => ({
  id: `wf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
  name: '',
  kind: 'both' as ComfyWorkflowKind,
  target: 'runpod-pod' as ComfyRenderTarget,
  endpointId: '',
  baseUrl: 'http://127.0.0.1:8188',
});

export const WorkflowGraphModal: React.FC<WorkflowGraphModalProps> = ({ open, initialWorkflowId, onClose, onSaved }) => {
  const [savedList, setSavedList] = useState<SavedComfyWorkflow[]>(() => listComfyWorkflows());
  const [draft, setDraft] = useState(emptyDraft);
  const [parsed, setParsed] = useState<{ api: SavedComfyWorkflow['graph']; uiLayout?: SavedComfyWorkflow['uiLayout'] } | null>(null);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showAllWidgets, setShowAllWidgets] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadWorkflow = useCallback((workflow: SavedComfyWorkflow) => {
    setDraft({
      id: workflow.id,
      name: workflow.name,
      kind: workflow.kind,
      target: workflow.target,
      endpointId: workflow.endpointId || '',
      baseUrl: workflow.endpointId || 'http://127.0.0.1:8188',
    });
    setParsed({ api: workflow.graph, uiLayout: workflow.uiLayout });
    setSettings({ ...workflow.settings });
    setSelectedNodeId(null);
    setError(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    setSavedList(listComfyWorkflows());
    const initial = initialWorkflowId ? getComfyWorkflow(initialWorkflowId) : null;
    if (initial) {
      loadWorkflow(initial);
    } else {
      setDraft(emptyDraft());
      setParsed(null);
      setSettings({});
      setSelectedNodeId(null);
      setError(null);
    }
  }, [open, initialWorkflowId, loadWorkflow]);

  const review = useMemo(() => (parsed ? reviewComfyWorkflow(parsed.api) : null), [parsed]);

  const graph = useMemo(
    () => (parsed ? toReactFlowElements(parsed.api, parsed.uiLayout) : { nodes: [], edges: [] }),
    [parsed],
  );

  const flowNodes: Node<ComfyNodeData>[] = useMemo(
    () => graph.nodes.map((n) => ({ ...n, selected: n.id === selectedNodeId })),
    [graph.nodes, selectedNodeId],
  );

  const widgets = useMemo(() => {
    if (!parsed || !selectedNodeId) return [];
    return listWorkflowWidgets(parsed.api, { exposedOnly: !showAllWidgets, manifest: review?.slots }).filter((w) => w.nodeId === selectedNodeId);
  }, [parsed, selectedNodeId, showAllWidgets, review]);

  const selectedNode = selectedNodeId && parsed ? parsed.api[selectedNodeId] : null;

  const ingestJson = (text: string, fallbackName?: string) => {
    try {
      const result = parseComfyWorkflow(text);
      const nextReview = reviewComfyWorkflow(result.api);
      setParsed(result);
      setSettings(extractWorkflowSettings(result.api));
      setDraft((prev) => ({
        ...prev,
        name: prev.name || fallbackName?.replace(/\.(json|txt)$/i, '') || 'Untitled Workflow',
        kind: nextReview.kind,
      }));
      setSelectedNodeId(null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse workflow JSON.');
    }
  };

  const onFilePicked = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    ingestJson(await file.text(), file.name);
    event.target.value = '';
  };

  const updateWidget = (widget: WorkflowWidget, rawValue: string | boolean) => {
    let value: unknown = rawValue;
    if (widget.kind === 'number' || widget.kind === 'seed') {
      const num = Number(rawValue);
      if (!Number.isFinite(num)) return;
      value = num;
    } else if (widget.kind === 'boolean') {
      value = Boolean(rawValue);
    }
    setSettings((prev) => ({ ...prev, [widget.key]: value }));
  };

  const handleSave = () => {
    if (!parsed || !review) {
      setError('Upload or paste a ComfyUI workflow JSON first.');
      return;
    }
    if (!draft.name.trim()) {
      setError('Give this workflow a name.');
      return;
    }
    const now = Date.now();
    const existing = getComfyWorkflow(draft.id);
    const endpointId = draft.target === 'existing-local' ? draft.baseUrl.trim() : draft.endpointId.trim() || undefined;
    const workflow: SavedComfyWorkflow = {
      id: draft.id,
      name: draft.name.trim(),
      kind: draft.kind,
      graph: parsed.api,
      graphHash: hashWorkflow(parsed.api),
      uiLayout: parsed.uiLayout,
      review,
      settings,
      target: draft.target,
      ...(endpointId ? { endpointId } : {}),
      autoEligible: draft.target !== 'runpod-pod' && Boolean(existing?.autoEligible),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    saveComfyWorkflow(workflow);
    setSavedList(listComfyWorkflows());
    onSaved?.(workflow);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[90] p-4">
      <div className="app-modal w-full max-w-6xl h-[85vh] flex flex-col overflow-hidden">
        <header className="flex justify-between items-center px-5 py-3 app-modal-header border-b app-divider">
          <div>
            <h2 className="text-base font-bold">ComfyUI Workflows</h2>
            <p className="text-xs app-muted">View nodes and edit settings only. Rendering runs on your selected target — no local ComfyUI install required.</p>
          </div>
          <button onClick={onClose} className="app-muted hover:text-white text-xl leading-none">&times;</button>
        </header>

        <div className="flex flex-1 min-h-0">
          <aside className="w-60 border-r app-divider p-3 space-y-3 overflow-y-auto bg-black/20">
            <button
              type="button"
              className="app-button app-primary w-full text-xs"
              onClick={() => {
                setDraft(emptyDraft());
                setParsed(null);
                setSettings({});
                setSelectedNodeId(null);
                setError(null);
              }}
            >
              + New Workflow
            </button>
            <div className="space-y-1">
              {savedList.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => loadWorkflow(w)}
                  className={`w-full text-left px-2 py-1.5 rounded text-xs truncate ${w.id === draft.id && parsed ? 'bg-indigo-500/20 text-indigo-200' : 'hover:bg-white/5 text-gray-300'}`}
                >
                  <div className="font-medium truncate">ComfyUI — {w.name}</div>
                  <div className="text-[10px] app-muted">{w.kind} · {w.target}</div>
                </button>
              ))}
              {savedList.length === 0 && <p className="text-[11px] app-muted">No saved workflows yet.</p>}
            </div>
          </aside>

          <section className="flex-1 flex flex-col min-w-0">
            <div className="p-3 border-b app-divider grid grid-cols-2 lg:grid-cols-4 gap-2">
              <label className="text-[10px] uppercase tracking-wide app-muted col-span-2 lg:col-span-1">
                Workflow JSON
                <input type="file" accept=".json,application/json" onChange={onFilePicked} className="block mt-1 text-[11px] text-gray-300 w-full" />
              </label>
              <label className="text-[10px] uppercase tracking-wide app-muted">
                Name
                <input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} className="app-select mt-1 w-full text-xs" placeholder="e.g. MiniMax H3 Singularity R2V" />
              </label>
              <label className="text-[10px] uppercase tracking-wide app-muted">
                Used for
                <select value={draft.kind} onChange={(e) => setDraft((d) => ({ ...d, kind: e.target.value as ComfyWorkflowKind }))} className="app-select mt-1 w-full text-xs">
                  <option value="image">Image</option>
                  <option value="video">Video</option>
                  <option value="both">Image &amp; Video</option>
                </select>
              </label>
              <label className="text-[10px] uppercase tracking-wide app-muted">
                Run target
                <select value={draft.target} onChange={(e) => setDraft((d) => ({ ...d, target: e.target.value as ComfyRenderTarget }))} className="app-select mt-1 w-full text-xs">
                  <option value="runpod-pod">RunPod Pod (confirm before run)</option>
                  <option value="hosted-endpoint">Hosted ComfyUI Endpoint</option>
                  <option value="existing-local">Existing Local Server (optional)</option>
                </select>
              </label>
              {draft.target === 'hosted-endpoint' && (
                <label className="text-[10px] uppercase tracking-wide app-muted col-span-2">
                  RunPod Serverless Endpoint ID
                  <input value={draft.endpointId} onChange={(e) => setDraft((d) => ({ ...d, endpointId: e.target.value }))} className="app-select mt-1 w-full text-xs" placeholder="e.g. abc123xyz" />
                </label>
              )}
              {draft.target === 'existing-local' && (
                <label className="text-[10px] uppercase tracking-wide app-muted col-span-2">
                  Existing ComfyUI URL (must already be running)
                  <input value={draft.baseUrl} onChange={(e) => setDraft((d) => ({ ...d, baseUrl: e.target.value }))} className="app-select mt-1 w-full text-xs" placeholder="http://127.0.0.1:8188" />
                </label>
              )}
            </div>

            {review && (
              <div className="px-3 py-2 border-b app-divider text-[11px] space-y-1 bg-indigo-500/5">
                <div className="text-gray-200">
                  <strong>AI review:</strong> {review.nodeCount} nodes · {review.models.length} models · prompt slot {review.slots.prompt ? `#${review.slots.prompt.nodeId}` : 'not found'} · outputs: {review.slots.outputs.map((o) => o.classType).join(', ') || 'none'}
                </div>
                {review.warnings.map((w, i) => <div key={i} className="text-amber-300/90">• {w}</div>)}
              </div>
            )}

            <div className="flex-1 min-h-0 relative bg-[#141519]">
              {parsed ? (
                <ReactFlowProvider>
                  <ReactFlow
                    nodes={flowNodes}
                    edges={graph.edges}
                    nodeTypes={nodeTypes}
                    fitView
                    nodesDraggable={false}
                    nodesConnectable={false}
                    edgesUpdatable={false}
                    deleteKeyCode={null}
                    onNodeClick={(_event, node) => setSelectedNodeId(node.id)}
                    onPaneClick={() => setSelectedNodeId(null)}
                    proOptions={{ hideAttribution: true }}
                  >
                    <Background gap={16} color="#2a2c33" />
                    <Controls showInteractive={false} />
                  </ReactFlow>
                </ReactFlowProvider>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-sm app-muted">Upload a ComfyUI JSON (UI or API format) or paste it below.</p>
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    rows={6}
                    className="app-select w-full max-w-xl text-xs font-mono"
                    placeholder='{"1": {"class_type": "CLIPTextEncode", "inputs": {"text": "..."}}}'
                  />
                  <button type="button" className="app-button app-primary text-xs" onClick={() => ingestJson(pasteText)} disabled={!pasteText.trim()}>
                    Load Pasted JSON
                  </button>
                </div>
              )}
            </div>

            {error && <div className="px-4 py-2 text-xs text-red-300 bg-red-500/10 border-t border-red-500/30">{error}</div>}

            <footer className="px-4 py-3 border-t app-divider flex items-center justify-between gap-2">
              <div>
                {parsed && (
                  <button
                    type="button"
                    className="app-button text-xs text-red-300"
                    onClick={() => {
                      deleteComfyWorkflow(draft.id);
                      setSavedList(listComfyWorkflows());
                      setParsed(null);
                    }}
                  >
                    Delete
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <button type="button" className="app-button text-xs" onClick={onClose}>Close</button>
                <button type="button" className="app-button app-primary text-xs" onClick={handleSave} disabled={!parsed}>
                  Save Workflow
                </button>
              </div>
            </footer>
          </section>

          <aside className="w-72 border-l app-divider p-3 overflow-y-auto bg-black/20">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold uppercase tracking-wide app-muted">Node Settings</h3>
              {selectedNode && (
                <button type="button" className="text-[10px] text-indigo-300" onClick={() => setShowAllWidgets((v) => !v)}>
                  {showAllWidgets ? 'Exposed only' : 'All settings'}
                </button>
              )}
            </div>
            {selectedNode && selectedNodeId ? (
              <div className="space-y-3">
                <div className="app-card p-2">
                  <div className="text-xs font-semibold text-gray-100">{selectedNode._meta?.title || selectedNode.class_type}</div>
                  <div className="text-[10px] app-muted">Node #{selectedNodeId} · {selectedNode.class_type} · graph locked</div>
                </div>
                {widgets.map((widget) => (
                  <label key={widget.key} className="block text-[11px] app-muted">
                    <span className="block mb-1 truncate" title={widget.inputName}>{widget.inputName}</span>
                    {widget.kind === 'boolean' ? (
                      <input type="checkbox" checked={Boolean(settings[widget.key])} onChange={(e) => updateWidget(widget, e.target.checked)} />
                    ) : widget.kind === 'text' ? (
                      <textarea
                        rows={4}
                        value={String(settings[widget.key] ?? '')}
                        onChange={(e) => updateWidget(widget, e.target.value)}
                        className="app-select w-full text-xs font-mono"
                      />
                    ) : widget.kind === 'number' || widget.kind === 'seed' ? (
                      <input
                        type="number"
                        step={widget.inputName === 'cfg' || widget.inputName === 'denoise' || widget.inputName.startsWith('strength') ? 0.05 : 1}
                        value={Number(settings[widget.key] ?? 0)}
                        onChange={(e) => updateWidget(widget, e.target.value)}
                        className="app-select w-full text-xs"
                      />
                    ) : (
                      <input
                        type="text"
                        value={String(settings[widget.key] ?? '')}
                        onChange={(e) => updateWidget(widget, e.target.value)}
                        className="app-select w-full text-xs"
                      />
                    )}
                  </label>
                ))}
                {widgets.length === 0 && <p className="text-[11px] app-muted">This node has no editable value widgets (only links).</p>}
              </div>
            ) : (
              <p className="text-[11px] app-muted">Select a node on the canvas to inspect and edit its settings. Nodes and wires are locked.</p>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};

export default WorkflowGraphModal;
