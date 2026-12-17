import type { Engine, Geometry, GeoJSONGeometry } from './index.js'

export interface Feature<P = Record<string, unknown> | null, G = GeoJSONGeometry | null> {
  type: 'Feature'
  id?: string | number
  properties: P
  geometry: G
}
export interface FeatureCollection<P = Record<string, unknown> | null, G = GeoJSONGeometry | null> {
  type: 'FeatureCollection'
  features: Feature<P,G>[]
}
export class GeoJSONError extends TypeError {
  readonly code: 'READ_GEOMETRY' | 'WRITE_GEOMETRY' | 'INVALID_FEATURE'
  readonly path: string
  constructor(code: GeoJSONError['code'], path: string, cause: unknown)
}
type Props = object | null
type Nullable<G,T> = null extends G ? T | null : T
export interface GeoJSONAdapter {
  read(value: GeoJSONGeometry): Geometry
  read<P extends Props,G extends GeoJSONGeometry | null>(value: Feature<P,G>): Feature<P,Nullable<G,Geometry>>
  read<P extends Props,G extends GeoJSONGeometry | null>(value: FeatureCollection<P,G>): FeatureCollection<P,Nullable<G,Geometry>>
  write(value: Geometry, layout?: 'XY' | 'XYZ'): GeoJSONGeometry
  write<P extends Props,G extends Geometry | null>(value: Feature<P,G>, layout?: 'XY' | 'XYZ'): Feature<P,Nullable<G,GeoJSONGeometry>>
  write<P extends Props,G extends Geometry | null>(value: FeatureCollection<P,G>, layout?: 'XY' | 'XYZ'): FeatureCollection<P,Nullable<G,GeoJSONGeometry>>
}
/** Keep IDs and property references. Coordinates are copied. Bounding boxes and foreign members are omitted. */
export function createGeoJSON(engine: Engine): GeoJSONAdapter
