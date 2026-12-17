export type ShotDesignerBatchJob = {
  shotNumber: number;
  beatId: string;
};

export type ShotDesignerBatchResult = {
  completed: number;
  failed: number;
  cancelled: boolean;
};

export const runShotDesignerBatch = async (input: {
  jobs: ShotDesignerBatchJob[];
  isCancelled: () => boolean;
  onJobStart?: (job: ShotDesignerBatchJob) => void;
  run: (job: ShotDesignerBatchJob) => Promise<void>;
  onJobSuccess?: (job: ShotDesignerBatchJob) => void;
  onJobError?: (job: ShotDesignerBatchJob, error: unknown) => void;
}): Promise<ShotDesignerBatchResult> => {
  let completed = 0;
  let failed = 0;
  let cancelled = false;
  for (const job of input.jobs) {
    if (input.isCancelled()) {
      cancelled = true;
      break;
    }
    try {
      input.onJobStart?.(job);
      await input.run(job);
      input.onJobSuccess?.(job);
      completed += 1;
    } catch (error) {
      input.onJobError?.(job, error);
      failed += 1;
    }
  }
  return { completed, failed, cancelled };
};
