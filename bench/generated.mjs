import { profile } from './profile.js'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { delimiter } from 'node:path'
import { jar } from '../tools/bindings.mjs'

const build = profile || 'auto'
const { init } = await import('../target/' + build + '/index.js')

const { read, jts } = await init()
const inventory = JSON.parse(readFileSync('target/' + build + '/inventory.json', 'utf8'))
const instances = process.argv.includes('--instances')
const constructors = process.argv.includes('--constructors')
const natural = constructors || instances || process.argv.includes('--natural')
const bindings = new Map()
for (const m of inventory.filter(m => m.path)) {
  const path = natural ? m.owner + '.' + m.name : m.path
  const fn = path.split('.').reduce((obj,k) => obj[k], jts)
  assert.equal(typeof fn, 'function', m.path)
  bindings.set(m.owner + '.' + m.name + '(' + m.params.join(',') + ')', { m, fn })
}

// Resolve all 172 signatures from the earlier geometry-focused inventory.
// Use inputs suited to specific preconditions (e.g. non-overlapping coverages).
const signatures = readFileSync('results/signatures.txt','utf8').trim().split(/\r?\n/)
const A = 'POLYGON ((0 0,4 0,4 4,0 4,0 0))'
const B = 'POLYGON ((2 1,6 1,6 5,2 5,2 1))'
const C = 'POLYGON ((4 0,8 0,8 4,4 4,4 0))'
const line = 'LINESTRING (0 0,2 1,4 0)'
const types = {
  'geom.Geometry': B, 'geom.Polygon': 'POLYGON ((0 0,8 0,8 8,0 8,0 0),(2 2,2 6,6 6,6 2,2 2))',
  'geom.Point': 'POINT (1 2)', 'geom.LineString': line, 'geom.LinearRing': 'LINEARRING (0 0,4 0,4 4,0 4,0 0)',
  'geom.MultiPoint': 'MULTIPOINT ((1 2),(3 4))', 'geom.MultiPolygon': 'MULTIPOLYGON (((0 0,4 0,4 4,0 4,0 0)))',
  'geom.MultiLineString': 'MULTILINESTRING ((0 0,1 1),(2 3,4 4))',
  'geom.GeometryCollection': 'GEOMETRYCOLLECTION (POINT (1 2), LINESTRING (0 0,1 2))',
  'geom.Envelope': A, 'geom.Coordinate[]': A, 'geom.Geometry[]': [A,C].join('|'),
  'geom.LineSegment': 'LINESTRING (0 0,5 3)', 'geom.Coordinate': 'POINT Z (2 1 3)',
  'geom.CoordinateSequence': 'LINESTRING (0 0,4 0,4 4,0 4,0 0)',
  'geom.PrecisionModel': '100', 'geom.GeometryFactory': 'default'
}
const coords = ['POINT Z (0 0 1)', 'POINT Z (4 4 2)', 'POINT Z (0 4 3)', 'POINT Z (4 0 2)', 'POINT Z (5 3 3)', 'POINT Z (1 1 2)']
function convert(t, value) {
  const g = jts.geom
  switch (t) {
    case 'geom.Coordinate': return g.Geometry.getCoordinate(read(value))
    case 'geom.Coordinate[]': return g.Geometry.getCoordinates(read(value))
    case 'geom.CoordinateSequence': return (value.startsWith('POINT') ? g.Point : g.LineString).getCoordinateSequence(read(value))
    case 'geom.LineSegment': return g.LineSegment.newInstance2(...g.Geometry.getCoordinates(read(value)))
    case 'geom.GeometryFactory': return g.GeometryFactory.newInstance0()
    case 'geom.Envelope': return g.Geometry.getEnvelopeInternal(read(value))
    case 'geom.PrecisionModel': return g.PrecisionModel.newInstance1_double(Number(value))
    case 'geom.Geometry[]': return value.split('|').map(read)
    case 'geom.prep.PreparedGeometry': return read(value).prepare()
    default: return types[t] ? read(value) : value
  }
}
function point(c) {
  return jts.geom.GeometryFactory.createPoint1_Coordinate(jts.geom.GeometryFactory.newInstance0(),c)
}

const original = new Set(signatures.map(s => s.split(' ').at(-1)))
const probes = new Set(original)
const supported = new Set([...Object.keys(types), 'int','double','boolean'])
const readable = new Set([...supported, 'java.lang.String'])
for (const t of ['geom.Envelope','geom.PrecisionModel','geom.GeometryFactory','geom.CoordinateSequence','geom.LineSegment'])
  readable.delete(t)
for (const [key, {m}] of bindings) {
  if (m.kind === 'new' || !readable.has(m.result) || !m.params.every(t => supported.has(t))) continue
  if (!types[m.owner] && !(m.kind === 'static' && m.owner.startsWith('algorithm.'))) continue
  if (m.owner === 'geom.GeometryCollection' && m.name.startsWith('getBoundary')) continue
  if (m.owner === 'geom.PrecisionModel' && m.name === 'hashCode') continue
  probes.add(key)
}
// Inspect state after construction using a public, zero-argument method.
// The JVM constructs the same overload independently by exact parameter types.
const observers = {
  'geom.Coordinate':'getY', 'geom.CoordinateXY':'getX', 'geom.CoordinateXYM':'getM',
  'geom.CoordinateXYZM':'getZ', 'geom.Envelope':'getDiameter', 'geom.LineSegment':'getLength',
  'geom.GeometryFactory':'getSRID', 'geom.PrecisionModel':'getScale', 'geom.Triangle':'area',
  'geom.LineString':'getLength', 'geom.LinearRing':'getLength', 'geom.Point':'getX',
  'math.Vector2D':'length', 'algorithm.MinimumDiameter':'getLength', 'operation.distance.DistanceOp':'distance',
  'linearref.LengthIndexedLine':'getEndIndex', 'operation.buffer.BufferParameters':'getQuadrantSegments',
  'geom.util.AffineTransformation':'getDeterminant'
}
if (constructors) {
  probes.clear()
  for (const [key,{m}] of bindings) {
    if (m.kind !== 'new' || !observers[m.owner] || !m.params.every(t=>supported.has(t))) continue
    probes.add(key)
  }
  assert(probes.size > 0)
}
const checks = []
for (const key of probes) {
  const {m, fn} = bindings.get(key) ?? {}
  assert(m, 'Missing signature ' + key)
  const instance = m.kind === 'instance'
  const input = constructors ? observers[m.owner] : instance ? (original.has(key) ? A : types[m.owner]) : ''
  const args = m.params.map((t,i) => {
    if (constructors) {
      if (t === 'int') return m.owner === 'geom.GeometryFactory' ? 4326 : i ? 1 : 4
      if (t === 'geom.CoordinateSequence' && m.owner === 'geom.Point') return coords[1]
      if (t === 'double') return 1.5 + i
      if (t === 'geom.Geometry') return m.owner === 'linearref.LengthIndexedLine' ? line : i ? C : A
    }
    if (!original.has(key)) {
      if (t === 'int') return 0
      if (t === 'double') return 0.25 + i * 0.1
      if (t === 'boolean') return false
      if (t === 'geom.Coordinate') return coords[i]
      if (t === 'geom.LineSegment') return 'LINESTRING (0 4,5 0)'
      if (t === 'geom.Envelope') return B
      if (t === 'geom.CoordinateSequence' && m.name === 'createPoint') return 'LINESTRING EMPTY'
      return types[t]
    }
    switch (t) {
      case 'geom.Geometry[]': return [A,C].join('|')
      case 'geom.Geometry':
        if (m.owner === 'operation.buffer.VariableBuffer') return line
        if (m.owner === 'shape.CubicBezierCurve') return i === 0 ? line : 'LINESTRING (0 1,1 2,3 2,4 1)'
        if (m.owner === 'operation.distance3d.Distance3DOp') return i === 0 ? 'POINT Z (0 0 2)' : 'POINT Z (3 4 6)'
        if (m.owner === 'coverage.CoveragePolygonValidator') return B
        return instance || i ? B : A
      case 'double': return 0.5
      case 'int': return m.name === 'getGeometryN' ? 0 : 1
      case 'boolean': return false
      case 'java.lang.String': return m.name === 'relate' ? 'T********' : 'x'
      default: throw Error(t)
    }
  })
  const params = m.params.map((t,i) => convert(t,args[i]))
  const receiver = instance && convert(m.owner,input)
  if (instance && !instances) params.unshift(receiver)
  let actual, error
  try {
    let value
    if (constructors) {
      const Type = m.owner.split('.').reduce((o,k) => o[k],jts)
      const object = new Type(...params)
      assert(object instanceof Type)
      value = object[input]()
    } else value = instances && instance ? receiver[m.name](...params) : fn(...params)
    if (m.result === 'geom.prep.PreparedGeometry') value = jts.geom.prep.PreparedGeometry.getGeometry(value)
    if (!constructors && m.result === 'geom.Coordinate' && value != null) value = point(value)
    if (m.result === 'geom.Coordinate[]') value = value.map(point)
    actual = Array.isArray(value) ? value.map(v => v?.write() ?? 'null').join('|') :
      value?.write ? value.write() : String(value)
  } catch (e) {
    error = String(e)
    actual = 'ERROR'
  }
  const fields = [m.owner, m.name, m.params.join(','), input, Buffer.from(actual).toString('base64'), ...args]
  checks.push({ instance, path: m.path, overloaded: m.path !== m.owner + '.' + m.name, error, actual, line: fields.join('\t') })
}

const classes = 'target/' + build + '/oracle'
mkdirSync(classes,{recursive:true})
execFileSync('javac', ['-d',classes,'-cp',jar,'bench/Oracle.java','bench/GeneratedOracle.java'])
const lines = execFileSync('java',['-cp',classes + delimiter + jar,'GeneratedOracle'],{
  input: checks.map(c=>c.line).join('\n')+'\n', encoding: 'utf8'
}).trimEnd().split(/\r?\n/)
assert.equal(lines.length, checks.length)
const failures = []
const expectedExceptions = []
for (const [i, verdict] of lines.entries()) {
  const { path, actual, error } = checks[i]
  // This public JTS constructor unconditionally rejects its inputs. Check
  // both errors explicitly, and keep this case separate from state checks.
  if (constructors && path.startsWith('geom.util.AffineTransformation.newInstance6_Coordinate_') &&
      verdict === 'oracle error java.lang.UnsupportedOperationException: Use AffineTransformationFactory instead' &&
      error === 'Error: Use AffineTransformationFactory instead') {
    expectedExceptions.push({path, error, verdict})
    continue
  }
  if (verdict !== 'pass' || error) failures.push({ path, actual: actual.slice(0,250), error, verdict: verdict.slice(0,250) })
}
const report = {
  ...(instances ? {instanceCalls: checks.filter(c => c.instance).length} : {}),
  ...(constructors ? {expectedExceptions} : {}),
  natural, overloaded: checks.filter(c => c.overloaded).length, exports: bindings.size,
  original: constructors ? 0 : original.size, checked: checks.length, passed: checks.length - failures.length, failures
}
writeFileSync('target/' + build + '/' + (constructors ? 'constructors' : instances ? 'instances' : natural ? 'natural' : 'comparisons') + '.json', JSON.stringify({ ...report, paths: checks.map(c => c.path) },null,2) + '\n')
console.log(report)
if (failures.length) process.exitCode = 1
