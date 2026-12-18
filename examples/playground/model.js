// Keep dispatch, arity and the copyable example together. No input is executed as code.
export const operations = [
  ['Intersection','intersection',2], ['Union','union',2], ['Difference (A − B)','difference',2],
  ['Symmetric difference','symDifference',2], ['Buffer','buffer',1,'Distance'],
  ['Simplify','simplify',1,'Tolerance'], ['Repair geometry','fix',1],
  ['Convex hull','convexHull',1], ['Centroid','getCentroid',1], ['Boundary','getBoundary',1],
  ['Envelope','getEnvelope',1], ['Contains','contains',2], ['Intersects','intersects',2],
  ['Covers','covers',2], ['Distance','distance',2], ['Is valid','isValid',1]
]

export const presets = {
  parcels: ['Parcel overlap','intersection','POLYGON ((0 4, 3 12, 12 11, 14 5, 7 0, 0 4))','POLYGON ((7 7, 12 14, 20 9, 17 1, 9 2, 7 7))'],
  road: ['Road corridor','buffer','LINESTRING (0 1, 5 4, 8 4, 11 8, 16 6, 19 9)','',1.2],
  courtyard: ['Courtyard','contains','POLYGON ((0 0, 14 0, 14 9, 0 9, 0 0), (4 3, 4 6, 10 6, 10 3, 4 3))','{"type":"Point","coordinates":[7,4]}'],
  repair: ['Self-crossing ring','fix','POLYGON ((0 0, 8 6, 0 6, 8 0, 0 0))',''],
  sliver: ['Narrow parcel','buffer','POLYGON ((0 0, 3.21 1.98, 1.36 5.07, -1.7 3.16, 0 0))','',-2],
  simplify: ['River bend','simplify','LINESTRING (0 3, 2 1.8, 3 2.1, 4 1, 6 2, 8 1.7, 10 5, 11 5.1, 12 7, 14 5, 15 5.3, 18 2)','',1],
  points: ['Point cloud','convexHull','{"type":"MultiPoint","coordinates":[[0,3],[3,7],[5,5],[9,2],[2,1],[6,3],[4,2],[7,8],[5,1],[10,5]]}','']
}

export function preset(id) {
  const [,op,a,b,n=1] = presets[id]
  return {op,a,b,n}
}

function parse(engine, raw, label) {
  try {
    const text = raw.trim()
    if (!text) throw Error('Enter a WKT or GeoJSON geometry.')
    if (text.length>60000) throw Error('Use fewer than 60,001 characters.')
    if (text.startsWith('{')) {
      const value = JSON.parse(text)
      const geometry = value.type==='Feature' ? value.geometry : value
      if (!geometry || geometry.type==='FeatureCollection') throw Error('Use a geometry or one Feature with geometry.')
      const factory = new engine.jts.geom.GeometryFactory()
      return [factory.fromGeoJSON(geometry), 'new engine.jts.geom.GeometryFactory().fromGeoJSON('+JSON.stringify(geometry)+')']
    }
    return [engine.read(text),'engine.read('+JSON.stringify(text)+')']
  } catch (error) { throw Error('Input '+label+' · '+error.message) }
}

export function calculate(engine, state) {
  const {op,n} = state
  const operation = operations.find(([,key])=>key===op)
  if (!operation) throw Error('Unknown operation')
  const binary = operation[2]===2
  if (operation[3] && (!Number.isFinite(n) || (op==='simplify' && n<0)))
    throw Error(op==='simplify' ? 'Enter a nonnegative tolerance.' : 'Enter a finite buffer distance.')
  const [a,readA] = parse(engine,state.a,'A')
  const [b,readB] = binary ? parse(engine,state.b,'B') : []
  const args = binary ? [b] : operation[3] ? [n] : []
  let expression = `a.${op}(${binary?'b':operation[3]?n:''})`
  let value
  if (op==='fix') {
    expression = 'engine.jts.geom.util.GeometryFixer.fix(a)'
    value = engine.jts.geom.util.GeometryFixer.fix(a)
  } else if (op==='simplify') {
    expression = `engine.jts.simplify.TopologyPreservingSimplifier.simplify(a, ${n})`
    value = engine.jts.simplify.TopologyPreservingSimplifier.simplify(a,n)
  } else {
    value = a[op](...args)
  }
  const scalar = typeof value!=='object'
  const inputs = [a.toGeoJSON(),b?.toGeoJSON()]
  const geometry = scalar ? null : value.toGeoJSON()
  const wkt = scalar ? String(value) : value.write()
  const stats = scalar ? [operation[0],wkt] :
    [value.isEmpty() ? 'Empty '+geometry.type : geometry.type, value.getArea(),value.getLength(),value.getNumPoints()]
  const code = [
    "import { init } from 'jts-wasm'",'','const engine = await init()',
    'const a = '+readA, ...(binary?['const b = '+readB]:[]),
    'const result = '+expression,scalar ? 'console.log(result)' : 'console.log(result.write())'
  ].join('\n')
  if (wkt.length>500000) throw Error('Result is too large to display. Try a smaller geometry.')
  return {inputs,geometry,wkt,stats,code,scalar,json:JSON.stringify(scalar ? value : geometry)}
}
