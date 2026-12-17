
export type CoordinateLayout = 'XY' | 'XYZ' | 'XYM' | 'XYZM'
export type GeoJSONGeometry =
  | { type: 'Point', coordinates: number[] }
  | { type: 'LineString' | 'MultiPoint', coordinates: number[][] }
  | { type: 'Polygon' | 'MultiLineString', coordinates: number[][][] }
  | { type: 'MultiPolygon', coordinates: number[][][][] }
  | { type: 'GeometryCollection', geometries: GeoJSONGeometry[] }

export interface BulkGeometryFactory {
  /** Copy one position or an empty array. Layout defaults to XY. */
  createPointFlat(data: Float64Array, layout?: CoordinateLayout): Jts_geom_Point
  /** Create a MultiPoint from interleaved ordinates in one transfer. */
  createMultiPointFlat(data: Float64Array, layout?: CoordinateLayout): Jts_geom_MultiPoint
  createLineStringFlat(data: Float64Array, layout?: CoordinateLayout): Jts_geom_LineString
  createLinearRingFlat(data: Float64Array, layout?: CoordinateLayout): Jts_geom_LinearRing
  /** Pass a closed shell and one closed array per interior ring. */
  createPolygonFlat(shell: Float64Array, holes?: Float64Array[], layout?: CoordinateLayout): Jts_geom_Polygon
  /** Import a geometry object with two or three ordinates per position. */
  fromGeoJSON(geometry: GeoJSONGeometry): Geometry
}

export interface Geometry {
  /** Copy ordinates in JTS traversal order. Defaults to XY. Missing ordinates are NaN.
   * Ring and component boundaries are omitted. Use WKB or GeoJSON to preserve structure. */
  toFloat64Array(layout?: CoordinateLayout): Float64Array
  /** Big-endian 2D WKB without SRID, like the default JTS WKBWriter. */
  toWKB(): Uint8Array
  /** Return a geometry object. Defaults to XY. XYZ requires finite Z values. */
  toGeoJSON(layout?: 'XY' | 'XYZ'): GeoJSONGeometry
}

/** Immutable polygon regions belonging to one overlaySources call. */
export interface OverlaySelection {
  intersection(other: OverlaySelection): OverlaySelection
  union(other: OverlaySelection): OverlaySelection
  difference(other: OverlaySelection): OverlaySelection
  symDifference(other: OverlaySelection): OverlaySelection
  /** Evaluate against the source snapshots and return an independent geometry. */
  toGeometry(): Geometry
  /** Opt in to finer output grids for failed small polygon projections
   * involving three to six sources, including results with holes.
   * Requires an explicit scale. Inputs stay snapped to the requested grid.
   * Try up to maxRefinements halvings (0–10, default 3).
   * Optional preferredRefinements (1 to maxRefinements) limits the initial
   * area comparison. On failure, predict a finer grid before wider merges
   * and accept the first complete recovery. May change scale and area.
   * With preferredRefinements below the limit, relativeAreaTolerance can
   * request up to two additional finer projections when relative area
   * error exceeds that fraction. This is a stopping target only. */
  toAdaptiveGeometry(maxRefinements?: number, options?: {
    preferredRefinements?: number
    relativeAreaTolerance?: number
    /** Rank decimal projections by grid area (default) or getArea() on
     * the returned doubles. Output scoring can change with translation. */
    areaScoring?: 'grid' | 'output'
  }): {
    geometry: Geometry
    /** Effective output scale, retaining the negative cell-width convention. */
    precisionScale: number
    /** Number of halvings used by the selected result. */
    refinements: number
    /** An eligible projection failed and no complete refinement was found. */
    unresolved: boolean
  }
}

export interface Engine {
  /** Snapshot two to six valid polygon sources with a common SRID.
   * An explicit precision scale snaps inputs once before selection. */
  overlaySources(inputs: readonly Geometry[], precisionScale?: number): OverlaySelection[]
  /** Strict polygonal XY overlay with local coordinates and world-coordinate validation.
   * Omit precisionScale for adaptive precision. Negative values specify cell width.
   * Lower-dimensional contacts produce an empty polygon. Throws on failed recovery. */
  robustOverlay(a: Geometry, b: Geometry, operation: 'intersection' | 'union' | 'difference' | 'symDifference',
    precisionScale?: number): Geometry
  /** Read WKB from the supplied byte view. Supports both byte orders. */
  readWKB(bytes: Uint8Array | Int8Array): Geometry
}
