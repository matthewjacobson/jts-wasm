import type { WorkerEngineOptions } from './worker-options.js'
import type { GeometryData, GeometryTask, StoredGeometry, TaskResult, TransferOptions } from './worker.js'

export interface WorkerPoolOptions extends WorkerEngineOptions {
  /** Number of parallel engines, 1 to 32. Defaults to 2. */
  size?: number
  /** Maximum jobs per worker message. Omit for automatic sizing up to 32. */
  chunkSize?: number
  /** Compile once in the caller, then send the module to every engine. Defaults on for multi-worker pools. */
  shareModule?: boolean
  /** Share private WKB snapshots in isolated browser contexts. Defaults to false. */
  sharedBuffers?: boolean
  wasmURL?: URL
  workerURL?: URL
}

export interface GeometryWorkerPool {
  /** Current number of engines. Zero while suspended. */
  readonly size: number
  /** Resize an idle pool to 0–32 workers. Zero suspends work until resized.
   * Encoded handles survive. Release all partitioned and replicated handles first.
   * Rejects while busy. Failure to initialize a new engine closes the pool. */
  resize(size:number): Promise<void>
  /** Whether shared WKB storage is active after checking browser support. */
  readonly sharedBuffers: boolean
  /** Dispatch to the next available worker. Keep input buffers intact until dispatch. */
  run<const T extends GeometryTask>(task:T, options?:TransferOptions): Promise<TaskResult<T>>
  /** Split independent tasks across workers and return results in input order. */
  batch<const T extends readonly GeometryTask[]>(tasks:T):
    Promise<{ -readonly [K in keyof T]:TaskResult<T[K]> }>
  /** Replicate by default. Partitioned inputs have one worker owner and a source snapshot for cross-owner pairs. */
  store(input:GeometryData, options?:{placement?:'replicated'|'partitioned'}): Promise<StoredGeometry>
  /** Keep only WKB bytes. Each job parses them on demand. */
  store(input:Uint8Array|Int8Array, options:{placement:'replicated'|'partitioned'|'encoded'}): Promise<StoredGeometry>
  release(handle:StoredGeometry): Promise<void>
  /** Abort running and queued requests and terminate every engine. */
  terminate(): void
}
export function createWorkerPool(options?:WorkerPoolOptions): Promise<GeometryWorkerPool>
