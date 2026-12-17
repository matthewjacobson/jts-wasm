import { profile } from './profile.js'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import ts from 'typescript'
const build = profile || 'auto'
const { init } = await import('../target/' + build + '/index.js')

const inventory = JSON.parse(readFileSync('target/' + build + '/inventory.json','utf8')).filter(m => m.path)
const { jts, read } = await init()
const groups = Object.groupBy(inventory, m => m.owner + '.' + m.name)
for (const [path, methods] of Object.entries(groups)) {
  const fn = path.split('.').reduce((obj, key) => obj[key], jts)
  assert.equal(typeof fn, 'function', path)
  for (const m of methods) {
    assert.equal(m.sourceNames.length, m.params.length)
    assert.equal(m.parameterNames.length, m.params.length + (m.kind === 'instance' ? 1 : 0))
    assert.equal(new Set(m.parameterNames).size, m.parameterNames.length)
    assert(!m.parameterNames.some(p => /^p\d+$/.test(p)), m.path)
  }
}

const { Coordinate: C, GeometryFactory: F, Geometry: G } = jts.geom
const f = F.newInstance()
const c = C.newInstance(1, 2)
const pt = F.createPoint(f, c)
const line = F.createLineString(f, [c, C.newInstance(4, 6)])
const seq = jts.geom.LineString.getCoordinateSequence(line)
assert.equal(G.getLength(line), 5)
assert.equal(F.createLineString(f, seq).write(), line.write())
assert.equal(F.createPoint(f).write(), 'POINT EMPTY')
assert.equal(F.createPoint(f, jts.geom.Point.getCoordinateSequence(pt)).write(), pt.write())
assert.equal(F.createPoint1_Coordinate(f,c).write(), pt.write())
assert.equal(F.createMultiPoint(f, [pt]).write(), F.createMultiPoint(f, [c]).write())
assert.throws(() => F.createMultiPoint(f, []), /Ambiguous.*createMultiPoint1_PointArray/)
assert.throws(() => F.createMultiPoint(f, [c, pt]), /No matching/)
assert.throws(() => F.createPoint(f, 0), /No matching/)
assert.throws(() => G.buffer(pt, 1, 1.5), /No matching/)
assert.throws(() => G.buffer(pt, 1, 2 ** 32), /No matching/)
assert.throws(() => C.newInstance(1, 2, 3, 4), /No matching/)
assert.equal(G.buffer(pt, 1, 4).area(), G.buffer2(pt, 1, 4).area())
assert.equal(G.buffer(pt, 1, 4, 1).area(), G.buffer3(pt, 1, 4, 1).area())
assert(G.equals(pt, pt))
assert.equal(jts.math.MathUtil.clamp(1.25, 0, 3), 1.25)
const polygon = read('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
assert.equal(jts.operation.union.PointGeometryUnion.union(pt, polygon).area(), 16)
const centroid = jts.algorithm.Centroid
const computed = centroid.getCentroid(centroid.newInstance(polygon))
assert.equal(C.distance(computed,centroid.getCentroid(polygon)), 0)
const coverage = jts.coverage.CoverageSimplifier
assert.equal(coverage.simplify([polygon], new Float64Array([0.1]))[0].area(),16)
assert.equal(coverage.simplify(coverage.newInstance([polygon]),0.1)[0].area(),16)

// Check the signatures and documentation a TypeScript editor actually resolves.
const source = build === 'native' ? 'target/native/calls.ts' : 'bench/calls.ts'
if (build === 'native') writeFileSync(source,readFileSync('bench/calls.ts','utf8').replace('../target/auto/', './'))
const program = ts.createProgram([source], {
  strict: true, noEmit: true, module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ES2022
})
const errors = ts.getPreEmitDiagnostics(program)
if (errors.length) throw Error(ts.formatDiagnostics(errors, {
  getCanonicalFileName: s=>s, getCurrentDirectory: process.cwd, getNewLine: ()=>'\n'
}))
const checker = program.getTypeChecker()
const file = program.getSourceFile(source)
function signature(binding) {
  const decl = file.statements.flatMap(s => ts.isVariableStatement(s) ? [...s.declarationList.declarations] : [])
    .find(d => d.name.getText(file) === binding)
  return checker.getResolvedSignature(decl.initializer)
}
const buffer = signature('polygon')
assert.deepEqual(buffer.parameters.map(p=>p.name), ['geometry','distance','quadrantSegments'])
assert.match(ts.displayPartsToString(buffer.getDocumentationComment(checker)), /buffer area/i)
assert(buffer.getJsDocTags().some(t=>t.name === 'throws'))
assert.match(ts.displayPartsToString(buffer.parameters[2].getDocumentationComment(checker)), /quadrant/i)
assert.deepEqual(signature('coordinate').parameters.map(p=>p.name), ['x','y'])
assert.deepEqual(signature('point').parameters.map(p=>p.name),['geometryFactory','coordinate'])
assert.match(ts.displayPartsToString(signature('point').getDocumentationComment(checker)), /given Coordinate/i)
assert.deepEqual(signature('simple').parameters.map(p=>p.name),['geometry','distanceTolerance'])
console.log('Overload behavior, parameter names, TypeScript diagnostics and editor documentation passed')
