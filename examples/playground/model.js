// Keep dispatch, arity and the copyable example together. No input is executed as code.
export const operations = [
  ['Intersection','intersection',2], ['Union','union',2], ['Difference (A − B)','difference',2],
  ['Symmetric difference','symDifference',2], ['Buffer','buffer',1,'Distance'],
  ['Simplify','simplify',1,'Tolerance'], ['Repair geometry','fix',1],
  ['Convex hull','convexHull',1], ['Centroid','getCentroid',1], ['Boundary','getBoundary',1],
  ['Envelope','getEnvelope',1], ['Contains','contains',2], ['Intersects','intersects',2],
  ['Covers','covers',2], ['Distance','distance',2], ['Is valid','isValid',1]
]

export const isOverlay = op=>['intersection','union','difference','symDifference'].includes(op)

export const comparisons = {
  notch: 'GEOS 838 · Follow the slit up from the bottom edge. OverlayNG closes it, shortening the perimeter by about 200 units.',
  rings: 'Both intersections cover the same square. The dots mark different starting vertices in the two rings.',
  spike: 'Input A is invalid. Its edge doubles back on itself. OverlayNG returns a polygon here, but this is not a general repair method.'
}

export const presets = {
  parcels: ['Parcel overlap','intersection','POLYGON ((0 4, 3 12, 12 11, 14 5, 7 0, 0 4))','POLYGON ((7 7, 12 14, 20 9, 17 1, 9 2, 7 7))'],
  // Adapted from JTS 1.20.0 testxml/misc/geos-bug838-union.xml (EDL 1.0).
  // Preserve the WKB input doubles. Shortening these decimals changes the example.
  notch: ['Narrow notch','union',
    'MULTIPOLYGON (((945069.5 1937161.4000000001, 945068.6 1937261.5, 945168.7000000001 1937262.3, 945170.5 1937062.1, 945069.5 1937161.4000000001)), ((945170.5000000001 1937062.1, 945169.6000000001 1937162.2, 945269.7 1937163.0999999999, 945270.6 1937063.0000000002, 945170.5000000001 1937062.1)))',
    'POLYGON ((945386.4161141206 1937063.9834535164, 945270.6 1937063, 945269.7000000001 1937163.1, 945169.6 1937162.2, 945168.7000000001 1937262.3, 945368.9 1937264.1, 945386.4161141206 1937063.9834535164))'],
  rings: ['Ring order','intersection','POLYGON ((0 0, 0 4, 4 4, 4 0, 0 0))','POLYGON ((2 2, 2 6, 6 6, 6 2, 2 2))'],
  spike: ['Invalid spike','intersection','POLYGON ((0 0, 0 6, 3 6, 3 2, 3 6, 6 6, 6 0, 0 0))','POLYGON ((1 1, 1 9, 5 9, 5 1, 1 1))'],
  road: ['Road corridor','buffer','LINESTRING (0 1, 5 4, 8 4, 11 8, 16 6, 19 9)','',1.2],
  courtyard: ['Courtyard','contains','POLYGON ((0 0, 14 0, 14 9, 0 9, 0 0), (4 3, 4 6, 10 6, 10 3, 4 3))','{"type":"Point","coordinates":[7,4]}'],
  repair: ['Self-crossing ring','fix','POLYGON ((0 0, 8 6, 0 6, 8 0, 0 0))',''],
  sliver: ['Narrow parcel','buffer','POLYGON ((0 0, 3.21 1.98, 1.36 5.07, -1.7 3.16, 0 0))','',-2],
  simplify: ['River bend','simplify','LINESTRING (0 3, 2 1.8, 3 2.1, 4 1, 6 2, 8 1.7, 10 5, 11 5.1, 12 7, 14 5, 15 5.3, 18 2)','',1],
  points: ['Point cloud','convexHull','{"type":"MultiPoint","coordinates":[[0,3],[3,7],[5,5],[9,2],[2,1],[6,3],[4,2],[7,8],[5,1],[10,5]]}','']
}

export function preset(id) {
  const [,op,a,b,n=1] = presets[id]
  return {op,a,b,n,mode:Object.hasOwn(comparisons,id)?'compare':'default'}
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

export function calculate(engine, state, mode='default') {
  const {op,n} = state
  const operation = operations.find(([,key])=>key===op)
  if (!operation) throw Error('Unknown operation')
  const binary = operation[2]===2
  if (operation[3] && (!Number.isFinite(n) || (op==='simplify' && n<0)))
    throw Error(op==='simplify' ? 'Enter a nonnegative tolerance.' : 'Enter a finite buffer distance.')
  const [a,readA] = parse(engine,state.a,'A')
  const [b,readB] = binary ? parse(engine,state.b,'B') : []
  const args = binary ? [b] : operation[3] ? [n] : []
  const inputs = [a.toGeoJSON(),b?.toGeoJSON()]
  let expression = `a.${op}(${binary?'b':operation[3]?n:''})`
  let value
  try {
    if (op==='fix') {
      expression = 'engine.jts.geom.util.GeometryFixer.fix(a)'
      value = engine.jts.geom.util.GeometryFixer.fix(a)
    } else if (op==='simplify') {
      expression = `engine.jts.simplify.TopologyPreservingSimplifier.simplify(a, ${n})`
      value = engine.jts.simplify.TopologyPreservingSimplifier.simplify(a,n)
    } else {
      value = a[op](...args)
    }
  } catch (err) {
    return {inputs,error:err.message || String(err)}
  }
  const scalar = typeof value!=='object'
  const geometry = scalar ? null : value.toGeoJSON()
  const wkt = scalar ? String(value) : value.write()
  const stats = scalar ? [operation[0],wkt] :
    [value.isEmpty() ? 'Empty '+geometry.type : geometry.type, value.getArea(),value.getLength(),value.getNumPoints()]
  const code = [
    "import { init } from 'jts-wasm'",'',mode==='ng' ? "const engine = await init({ overlay: 'ng' })" : 'const engine = await init()',
    'const a = '+readA, ...(binary?['const b = '+readB]:[]),
    'const result = '+expression,scalar ? 'console.log(result)' : 'console.log(result.write())'
  ].join('\n')
  if (wkt.length>500000) throw Error('Result is too large to display. Try a smaller geometry.')
  const result = {inputs,geometry,wkt,stats,code,scalar,json:JSON.stringify(scalar ? value : geometry)}
  if (state.mode==='compare' && isOverlay(op)) {
    result.normalized = JSON.stringify(value.norm().toGeoJSON())
  }
  return result
}

export function difference(a,b) {
  if (a.error || b.error) return a.error && b.error ? 'Both runs failed' : (a.error?'JTS default':'OverlayNG')+' failed'
  if (a.json===b.json) return 'Identical XY output'
  if (a.normalized===b.normalized) return 'Same normalized XY geometry · Order differs'
  const changes = ['Area','Length','Points'].flatMap((label,i)=>{
    const delta=b.stats[i+1]-a.stats[i+1]
    return delta ? [label+' '+(delta>0?'+':'')+Number(delta.toPrecision(5))] : []
  })
  return 'Different normalized XY output'+(changes.length?' · OverlayNG − default · '+changes.join(' · '):'')
}
