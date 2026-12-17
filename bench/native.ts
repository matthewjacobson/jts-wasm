import { init } from '../target/native/index.js'

const { jts, read } = await init()
const { Geometry, Coordinate, CoordinateXY, GeometryFactory, Point, Polygon } = jts.geom
const factory = new GeometryFactory()
const coordinate = new Coordinate(3, 4)
const point = factory.createPoint(coordinate)
const circle = point.buffer(10, 8)
const line = factory.createLineString([new CoordinateXY(0, 0), coordinate])
const restored = new jts.io.WKTReader(factory).read(point.write())
const same = read('POINT (3 4)')
if (!(same instanceof Point) || same.getX() !== 3 || !same.equalsExact(point) ||
    !same.equalsExact(point, 0.001) || line.getLength() !== 5 ||
    !(circle instanceof Polygon) || !circle.getExteriorRing()?.isClosed() ||
    !restored?.equalsExact(point) || !circle.prepare().contains(point)) throw Error('Unexpected result')
const bytes = new jts.io.WKBWriter().write(point)
if (!bytes || new jts.io.WKBReader().read(new Uint8Array(bytes))?.write() !== point.write())
  throw Error('WKB round trip failed')

if (false) {
  // @ts-expect-error Abstract geometry has no constructor.
  new Geometry()
  // @ts-expect-error A coordinate needs numeric ordinates.
  new Coordinate('3', 4)
  // @ts-expect-error No receiver argument on the prototype.
  factory.createPoint(factory, coordinate)
  // @ts-expect-error A factory is not a coordinate.
  factory.createPoint(factory)
  // @ts-expect-error Not all geometries have an X ordinate.
  read('POINT EMPTY').getX()
}

const xy = new Float64Array([0, 0, 3, 4])
const packed = factory.createLineStringFlat(xy)
const decoded = (await init(undefined,{robustOrientation:true,robustArea:true,robustIntersection:true,robustGrid:true})).readWKB(packed.toWKB())
const positions: Float64Array = factory.fromGeoJSON(decoded.toGeoJSON()).toFloat64Array()
if (positions[3] !== 4 || decoded.getLength() !== 5) throw Error('Packed example failed')
if (false) {
  // @ts-expect-error A coordinate block must have double precision.
  factory.createMultiPointFlat(new Float32Array([1,2]))
  // @ts-expect-error Unsupported layout.
  packed.toFloat64Array('ZXY')
}
