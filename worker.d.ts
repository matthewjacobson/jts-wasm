import type { WorkerEngineOptions, OverlayOptions } from './worker-options.js'
import type { GeoJSONGeometry } from './index.js'

declare const stored: unique symbol
/** Owned by the worker that created it. Call release when finished. */
export interface StoredGeometry { readonly [stored]: true }
export type GeometryData = string | Uint8Array | Int8Array | GeoJSONGeometry
export type GeometryInput = GeometryData | StoredGeometry
export type GeometryFormat = 'area' | 'wkb' | 'wkt' | 'geojson' | 'xy'
export type GeometryTask =
  | { op:'area' | 'length', a:GeometryInput }
  | { op:'isValid', a:GeometryInput }
  | { op:'intersects' | 'contains', a:GeometryInput, b:GeometryInput }
  | { op:'distance', a:GeometryInput, b:GeometryInput }
  | { op:'buffer', a:GeometryInput, distance:number, format?:GeometryFormat }
  | { op:'convert' | 'convexHull' | 'fix', a:GeometryInput, format?:GeometryFormat }
  | { op:'intersection' | 'union' | 'difference' | 'symDifference', a:GeometryInput, b:GeometryInput, format?:GeometryFormat,
      /** Use fixed-grid OverlayNG. Positive values specify scale, negative values specify grid spacing. */
      precisionScale?:number } & OverlayOptions

interface Output { area:number; wkb:Uint8Array<ArrayBuffer>; wkt:string; geojson:GeoJSONGeometry; xy:Float64Array<ArrayBuffer> }
export type TaskResult<T extends GeometryTask> =
  T extends { op:'area' | 'length' | 'distance' } ? number :
  T extends { op:'isValid' | 'intersects' | 'contains' } ? boolean :
  T extends { format:infer F extends GeometryFormat } ? Output[F] :
  'format' extends keyof T ? Output[GeometryFormat] : Output['wkb']

/** Listed buffers transfer ownership and become detached in the caller. */
export interface TransferOptions { transfer?: ArrayBuffer[] }
export interface GeometryWorker {
  run<const T extends GeometryTask>(task:T, options?:TransferOptions): Promise<TaskResult<T>>
  batch<const T extends readonly GeometryTask[]>(tasks:T, options?:TransferOptions):
    Promise<{ -readonly [K in keyof T]:TaskResult<T[K]> }>
  store(input:GeometryData, options?:TransferOptions): Promise<StoredGeometry>
  release(handle:StoredGeometry): Promise<void>
  /** Immediately stop the worker and reject any pending requests. */
  terminate(): void
}
export function createWorker(options?:WorkerEngineOptions & {wasmURL?:URL,workerURL?:URL}): Promise<GeometryWorker>
