/**
 * Runs one job in a dedicated Web Worker, in the browser only. Shared by the tool clients
 * (merge-client.ts, split-client.ts).
 *
 * One worker per job: terminating it is the only way to stop pdf-lib mid-way, and it gives all
 * memory back as soon as the job ends. Input bytes are transferred to the worker and results
 * are transferred back; nothing is sent over the network.
 */

/** Failures of the run itself, as opposed to the job's own failures. */
export type RunFailure =
  /** Took longer than the time limit, e.g. a hostile file that keeps the parser busy. */
  | "timeout"
  /** The worker crashed or could not start (often out of memory on phones). */
  | "worker"
  /** Stopped by the user. */
  | "cancelled"
  /** Reading the input ran out of memory. */
  | "memory"
  | "unknown";

export interface WorkerRun<T> {
  /** Resolves with the job's result, or rejects with an error from `makeError` or `onMessage`. */
  result: Promise<T>;
  cancel: () => void;
}

/** What to do after a message: finish with a value, fail, or keep waiting (progress). */
export type MessageOutcome<T> = { value: T } | { error: Error } | undefined;

export interface WorkerRunOptions<TResponse, T> {
  createWorker: () => Worker;
  /** Reads the input and builds the request. Runs under the time limit. */
  prepare: () => Promise<{ request: unknown; transfer: Transferable[] }>;
  /** Validates messages from the worker; anything else is ignored. */
  isResponse: (data: unknown) => data is TResponse;
  onMessage: (message: TResponse) => MessageOutcome<T>;
  makeError: (reason: RunFailure) => Error;
  timeoutMs: number;
}

export function runInWorker<TResponse, T>({
  createWorker,
  prepare,
  isResponse,
  onMessage,
  makeError,
  timeoutMs,
}: WorkerRunOptions<TResponse, T>): WorkerRun<T> {
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settle: ((error: Error) => void) | null = null;

  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }

  const result = new Promise<T>((resolve, reject) => {
    let done = false;
    const fail = (error: Error) => {
      if (done) return;
      done = true;
      stop();
      reject(error);
    };
    settle = fail;

    timer = setTimeout(() => fail(makeError("timeout")), timeoutMs);

    void (async () => {
      let prepared: { request: unknown; transfer: Transferable[] };
      try {
        prepared = await prepare();
      } catch (error) {
        fail(makeError(error instanceof RangeError ? "memory" : "unknown"));
        return;
      }
      if (done) return; // cancelled while reading

      try {
        worker = createWorker();
      } catch {
        fail(makeError("worker"));
        return;
      }
      worker.addEventListener("error", () => fail(makeError("worker")));
      worker.addEventListener("messageerror", () => fail(makeError("worker")));
      worker.addEventListener("message", (event: MessageEvent<unknown>) => {
        if (done || !isResponse(event.data)) return;
        const outcome = onMessage(event.data);
        if (!outcome) return;
        if ("error" in outcome) {
          fail(outcome.error);
        } else {
          done = true;
          stop();
          resolve(outcome.value);
        }
      });

      worker.postMessage(prepared.request, prepared.transfer);
    })();
  });

  return {
    result,
    cancel: () => settle?.(makeError("cancelled")),
  };
}
