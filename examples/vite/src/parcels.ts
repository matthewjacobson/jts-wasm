import type { Engine } from 'jts-wasm'
import { createGeoJSON, type FeatureCollection } from 'jts-wasm/geojson'

// A local planning grid in metres. The west parcel has a courtyard.
const parcels: FeatureCollection<{ name: string }, { type: 'Polygon', coordinates: number[][][] }> = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', id: 'A', properties: { name: 'West garden' },
      geometry: { type: 'Polygon', coordinates: [
        [[1,1],[5,1],[5,5],[1,5],[1,1]], [[2,2],[2,3],[3,3],[3,2],[2,2]]
      ] } },
    { type: 'Feature', id: 'B', properties: { name: 'East garden' },
      geometry: { type: 'Polygon', coordinates: [[[6,1],[9,1],[9,5],[6,5],[6,1]]] } }
  ]
}

export function survey(engine: Engine) {
  const codec = createGeoJSON(engine)
  const { features } = codec.read(parcels)
  const index = engine.createSTRtree(features.map(f => f.geometry))
  const factory = new engine.jts.geom.GeometryFactory()

  return (width: number) => {
    const strip = factory.createPolygonFlat(new Float64Array([0,0,width,0,width,6,0,6,0,0]))
    const hits = new Set(index.query(strip))
    const rows = features.map((feature, i) => {
      const clipped = hits.has(i) ? feature.geometry.intersection(strip) : null
      return {
        ...feature, area: clipped?.getArea() ?? 0, geometry: clipped,
        bytes: feature.geometry.toWKB()
      }
    })
    // A boundary-only touch is not a parcel with affected area.
    const output = codec.write({ type: 'FeatureCollection', features: rows.filter(f => f.area > 0) })
    return { parcels, rows, output, strip: strip.toWKB() }
  }
}
