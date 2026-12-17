import 'jsts/org/locationtech/jts/monkey.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import STRtree from 'jsts/org/locationtech/jts/index/strtree/STRtree.js'
import GeometrySnapper from 'jsts/org/locationtech/jts/operation/overlay/snap/GeometrySnapper.js'
import Polygonizer from 'jsts/org/locationtech/jts/operation/polygonize/Polygonizer.js'
import TopologyPreservingSimplifier from 'jsts/org/locationtech/jts/simplify/TopologyPreservingSimplifier.js'
import GeometryPrecisionReducer from 'jsts/org/locationtech/jts/precision/GeometryPrecisionReducer.js'
import PrecisionModel from 'jsts/org/locationtech/jts/geom/PrecisionModel.js'

export function load() {
  const reader = new GeoJSONReader(), writer = new GeoJSONWriter()
  return {
    GeometrySnapper, Polygonizer, TopologyPreservingSimplifier, GeometryPrecisionReducer, PrecisionModel,
    read: g => reader.read(g),
    write: g => writer.write(g),
    array: collection => collection.toArray(),
    index(shapes) {
      const tree = new STRtree()
      shapes.forEach((g, i) => tree.insert(g.getEnvelopeInternal(), i))
      return g => tree.query(g.getEnvelopeInternal()).toArray()
    }
  }
}
