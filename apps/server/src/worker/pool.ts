export interface WorkerPool {
  run(toolSlug: string, modeId: string, input: unknown, signal: AbortSignal): Promise<unknown>;
  close(): Promise<void>;
}
