import { init } from 'jts-wasm'

const engine = await init()
const { Coordinate, GeometryFactory } = engine.jts.geom
const site = new GeometryFactory().createPoint(new Coordinate(2, 2))
const parcel = engine.read('POLYGON ((0 0,4 0,4 4,0 4,0 0))')

console.log(parcel.prepare().contains(site)) // true
console.log(parcel.getArea()) // 16
