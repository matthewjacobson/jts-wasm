import {init} from 'jts-wasm'
import asset from 'jts-wasm/jts.wasm?url'

export async function load() {
  const engine = await init(new URL(asset, self.location.href))
  const {geom, operation, simplify, precision, values} = engine.jts
  const factory = new geom.GeometryFactory()
  return {
    GeometrySnapper: operation.overlay.snap.GeometrySnapper,
    Polygonizer: operation.polygonize.Polygonizer,
    TopologyPreservingSimplifier: simplify.TopologyPreservingSimplifier,
    GeometryPrecisionReducer: precision.GeometryPrecisionReducer,
    PrecisionModel: geom.PrecisionModel,
    read: g => factory.fromGeoJSON(g),
    write: g => g.toGeoJSON(),
    array: collection => values.toGeometries(collection),
    index(shapes) {
      const tree = engine.createSTRtree(shapes)
      return g => tree.query(g)
    }
  }
}
