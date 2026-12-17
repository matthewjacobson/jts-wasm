import { loadEngine } from './engines.js'
import { workloads, measure } from './workloads.js'

const start = performance.now()
const api = await loadEngine(process.argv[2])
const ready = performance.now() - start
const firstArea = api.area(api.read('POINT (0 0)').buffer(1))
const first = performance.now() - start
if (Math.abs(firstArea - 3.121445152258052) > 1e-10) throw new Error('First buffer failed')

const jobs = workloads(api)
if (process.argv.includes('--native')) {
  const native = process.argv[2] === 'native'
  const { Coordinate: C, GeometryFactory: F, Geometry: G, Point: P } = api.jts.geom
  const factory = native ? new F() : F.newInstance()
  const batch = fn => () => {
    let result = 0
    for (let i = 1; i <= 256; i++) result += fn(i)
    return result
  }
  const point = api.read('POINT (3 4)')
  jobs['Point getX × 256'] = batch(native ? () => point.getX() : () => P.getX(point))
  jobs['Get area × 256'] = batch(native ? () => a.getArea() : () => G.getArea(a))
  jobs['Coordinate + getX × 256'] = batch(native ?
    i => new C(i,2).getX() : i => C.getX(C.newInstance(i,2)))
  jobs['Coordinate + point + getX × 256'] = batch(native ?
    i => factory.createPoint(new C(i,2)).getX() : i => P.getX(F.createPoint(factory,C.newInstance(i,2))))
  jobs['Buffer (2 arguments)'] = native ? () => a.buffer(2,8).area() : () => G.buffer(a,2,8).area()
  for (const key of ['Coordinate + getX × 256','Coordinate + point + getX × 256']) {
    if (jobs[key]() !== 32896) throw Error('Wrong coordinate sum')
  }
  if (jobs['Buffer (2 arguments)']() !== jobs.Buffer()) throw Error('Inconsistent buffers')
}

const samples = {}
const entries = Object.entries(jobs)
const offset = Number(process.argv[3]) * 2
for (let i = 0; i < entries.length; i++) {
  const [key, fn] = entries[(i + offset) % entries.length]
  measure(fn, 350)
  samples[key] = Array.from({ length: 7 }, () => measure(fn, 75))
}
console.log(JSON.stringify({ ready, first, samples }))
