import { useEffect, useState } from 'react';

import type { ComfyWorkflowKind, SavedComfyWorkflow } from '../services/comfyWorkflow';
import { listComfyWorkflows, subscribeComfyWorkflows, toComfyModelOption } from '../services/comfyWorkflowStore';

export const useComfyWorkflows = (kind?: ComfyWorkflowKind): SavedComfyWorkflow[] => {
  const [workflows, setWorkflows] = useState<SavedComfyWorkflow[]>(() => listComfyWorkflows(kind));
  useEffect(() => {
    setWorkflows(listComfyWorkflows(kind));
    return subscribeComfyWorkflows(() => setWorkflows(listComfyWorkflows(kind)));
  }, [kind]);
  return workflows;
};

export const useComfyModelOptions = (kind?: ComfyWorkflowKind) => {
  const workflows = useComfyWorkflows(kind);
  return workflows.map(toComfyModelOption);
};
