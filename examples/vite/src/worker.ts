import { createWorkerPool } from 'jts-wasm/worker-pool'
import wasm from 'jts-wasm/jts.wasm?url'
import worker from 'jts-wasm/worker-runtime?worker&url'

export const wasmURL = new URL(wasm, location.href)

export function startPool() {
  return createWorkerPool({
    wasmURL, workerURL: new URL(worker, location.href), size: 2, chunkSize: 1
  })
}
