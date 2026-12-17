import { evaluateCases, expandedCases, workloads, measure } from './workloads.js'
import { polygon } from './cases.js'

function script(src) {
  return new Promise((resolve,reject) => {
    const element = document.createElement('script')
    element.onload = resolve
    element.onerror = () => reject(Error('Failed to load ' + src))
    element.src = src
    document.head.append(element)
  })
}

async function load(name) {
  if (name === 'teavm' || name === 'baseline' || name === 'standard') {
    const { init } = await import(name === 'baseline' ? '/baseline/index.js' : name === 'standard' ? '/target/standard/index.js' : '/index.js')
    const engine = await init()
    return { engine, geom: engine.jts.geom, read:engine.read, area:g=>g.getArea(),
      write:g=>g.write(), fix:g=>g.fix() }
  }
  const graal = name === 'wasmts'
  await script(graal ? '/wasmts.js' : '/jsts.min.js')
  if (graal) {
    // The published loader returns before its global API becomes available.
    const deadline = performance.now() + 30000
    while (!globalThis.wasmts?.io?.WKTWriter) {
      if (performance.now() > deadline) throw Error('WasmTS did not initialize')
      await new Promise(resolve => setTimeout(resolve, 1))
    }
  }
  const {io,geom} = globalThis[name]
  const reader = graal ? io.WKTReader.create0() : new io.WKTReader()
  const writer = graal ? io.WKTWriter.create0() : new io.WKTWriter()
  return { geom, read:wkt=>reader.read(wkt), write:g=>writer.write(g), area:g=>g.getArea(),
    fix: graal ? g=>geom.util.GeometryFixer.fix(g) : undefined }
}

let api, held
function pointJob(name) {
  const { Coordinate, GeometryFactory } = api.geom
  const graal = name === 'wasmts'
  const factory = graal ? GeometryFactory.create0() : new GeometryFactory()
  const create = graal ? i => GeometryFactory.createPoint(factory,Coordinate.create2(i,2))
    : i => factory.createPoint(new Coordinate(i,2))
  return () => {
    let total = 0
    for (let i = 1; i <= 256; i++) total += create(i).getX()
    return total
  }
}

export async function start(name) {
  performance.clearResourceTimings()
  const begin = performance.now()
  api = await load(name)
  const ready = performance.now() - begin
  const area = api.area(api.read('POINT (0 0)').buffer(1))
  const first = performance.now() - begin
  if (Math.abs(area - 3.121445152258052) > 1e-10) throw Error('Bad first result')
  const resources = performance.getEntriesByType('resource').map(entry => ({
    path:new URL(entry.name).pathname, bytes:entry.encodedBodySize, transfer:entry.transferSize
  }))
  return {ready, first, resources}
}

export function check(name) {
  if (pointJob(name)() !== 32896) throw Error('Wrong point constructor result')
  if (api.engine) {
    const { Point, Polygon } = api.geom
    const point = api.read('POINT (3 4)')
    if (!(point instanceof Point && point.buffer(2,8) instanceof Polygon &&
      point.equalsExact(point) && point.equalsExact(point,0.1))) throw Error('Class API failed')
  }
  return { core:evaluateCases(api), expanded:name==='teavm' && expandedCases(api.engine) }
}

export async function run(name,round,bulk) {
  const jobs = bulk ? (await import('./bulk-workloads.js')).bulkJobs(api.engine,name==='teavm') : workloads(api)
  if (!bulk) jobs['Construct point + getX × 256'] = pointJob(name)
  const entries = Object.entries(jobs)
  const samples = {}
  for (let i = 0; i < entries.length; i++) {
    const [key,fn] = entries[(i + round * 4) % entries.length]
    measure(fn,250)
    samples[key] = Array.from({length:5},()=>measure(fn,75))
  }
  return samples
}

export async function checkTransfers(fixtures) {
  const { checkBulk } = await import('./bulk-checks.js')
  return checkBulk(api.engine,fixtures)
}

export async function retain(count,name,bulk) {
  if (bulk) {
    const { retainBulk } = await import('./bulk-workloads.js')
    held = retainBulk(api.engine,name==='teavm',count)
    return
  }
  held = Array.from({length:count},()=>api.read(polygon))
  if (held.some(g=>api.area(g) <= 0)) throw Error('Invalid retained polygon')
}

export function release() {
  held = null
}

// Use only operations supported by every engine. Fixture loading and JVM
// comparisons are outside the timed batches, as is parsing the probe points.
export async function geographic(){
  const data=await (await fetch('/gis.json')).json()
  const inputs=Object.values(data).flatMap(({wkts,refs})=>wkts.map((w,i)=>[w,refs[i]]))
  const parse=()=>inputs.map(([w])=>api.read(w))
  const shapes=parse(),points=inputs.map(([,r])=>api.read(r[4]))
  const areas=gs=>gs.map(g=>api.area(g))
  const query=()=>shapes.map((g,i)=>g.intersects(points[i]))
  const a=areas(shapes),hits=query(),errors=[]
  for(const [i,[,[,area,,,,expected]]] of inputs.entries()){
    if(!Number.isFinite(a[i])||Math.abs(a[i]-area)>1e-9*Math.max(1,area)||hits[i]!==expected)errors.push(i)
  }
  const times={}
  for(const [key,fn] of Object.entries({parseArea:()=>areas(parse()),query})){
    const samples=[]
    for(let r=0;r<9;r++){
      const start=performance.now()
      const values=fn()
      const elapsed=performance.now()-start
      const expected=key==='query'?hits:a
      if(values.some((v,i)=>v!==expected[i]))throw Error('Unstable GIS result')
      if(r>=2)samples.push(elapsed)
    }
    times[key]=samples
  }
  return {features:inputs.length,vertices:inputs.reduce((n,[,r])=>n+r[0],0),errors,times}
}
