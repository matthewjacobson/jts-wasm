import { init, isOverloadError } from 'jts-wasm'
import { createGeoJSON, GeoJSONError } from 'jts-wasm/geojson'
import { survey } from './src/parcels.ts'

const engine = await init()
const measure = survey(engine)
const reader = createGeoJSON(engine)
const { GeometryFactory, Coordinate } = engine.jts.geom
const point = new GeometryFactory().createPoint(new Coordinate(3,4))

function check(ok: boolean) {
  if (!ok) throw new Error('Consumer assertion failed')
}
check(point.getX() === 3 && point.buffer(1, 4).contains(point))
check(engine.readWKB(point.toWKB()).equalsExact(point))
try {
  // @ts-expect-error The overload must reject invalid arguments at compile time and runtime.
  point.buffer('bad')
  throw Error('Invalid buffer accepted')
} catch (e) {
  check(isOverloadError(e))
}
try {
  reader.read({type: 'Polygon',coordinates: [[[0,0],[1,0],[0,1]]]})
  throw Error('Unclosed ring accepted')
} catch (e) {
  check(e instanceof GeoJSONError && e.code === 'READ_GEOMETRY')
}
const results = [0.5, 2.5, 5, 6, 7, 10].map(width => {
  const { output, rows } = measure(width)
  const roundtrip = reader.read(output)
  check(roundtrip.features.every(f => f.geometry?.isValid() === true))
  return { width, ids: output.features.map(f => f.id),
    total: rows.reduce((sum,row) => sum + row.area,0) }
})
console.log(JSON.stringify(results))
