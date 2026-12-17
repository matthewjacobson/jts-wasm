import { init } from '../target/auto/index.js'

const { jts, read } = await init()
const { Geometry, Coordinate, GeometryFactory, CoordinateXY, PrecisionModel } = jts.geom
const factory = GeometryFactory.newInstance()
const coordinate = Coordinate.newInstance(3, 4)
const point = GeometryFactory.createPoint(factory, coordinate)
if (!point) throw Error('Missing point')
const polygon = Geometry.buffer(point, 2, 8)
const wkbWriter = jts.io.WKBWriter.newInstance()
const bytes = jts.io.WKBWriter.write(wkbWriter, point)
if (!bytes) throw Error('Missing WKB')
const reader = jts.io.WKBReader.newInstance()
const restored = jts.io.WKBReader.read(reader, new Uint8Array(bytes.buffer))
const coordinateFromSubtype = Coordinate.newInstance(CoordinateXY.newInstance(1, 2))
const model = PrecisionModel.newInstance(PrecisionModel.newInstance(100))
const line = read('LINESTRING (0 0, 3 4, 6 8)')
const simple = jts.simplify.DouglasPeuckerSimplifier.simplify(line, 0.1)

if (!polygon || restored?.write() !== point.write() || Coordinate.getX(coordinateFromSubtype) !== 1 ||
  PrecisionModel.getScale(model) !== 100 || simple?.write() !== 'LINESTRING (0 0, 6 8)') throw Error('Unexpected result')

if (false) {
  // @ts-expect-error Coordinates and geometry factories are different handles.
  GeometryFactory.createPoint(factory, factory)
  // @ts-expect-error The quadrant count must be a number.
  Geometry.buffer(point, 1, 'eight')
  // @ts-expect-error Wrong arity.
  Coordinate.newInstance(1, 2, 3, 4, 5)
}
