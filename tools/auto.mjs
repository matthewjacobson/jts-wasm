import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { selectProfile, matches } from './profiles.mjs'
import { graphJar } from './graph.mjs'
import { documentation } from './docs.mjs'
import { planAliases } from './upstream-aliases.mjs'
import { dispatcher } from './dispatch.mjs'
import { generator, jar, upstream, lock } from './bindings.mjs'
import { arrayBridge } from './array-bridge.mjs'
import { surfaceBindings } from './surface.mjs'
import { compilePlugins } from './runtime-plugins.mjs'
import { mapReleasedPlatform } from './teavm-platform.mjs'
import { accessArgs, factoryPlan } from './upstream-access.mjs'
import { adapters } from './upstream-adapters.mjs'
import { nativeBindings } from './native.mjs'

const native = process.argv.includes('--native')
const baseline = process.argv.includes('--baseline')
const bulk = native && !baseline
const stock = bulk && process.argv.includes('--stock-graph')
const {profile,standard,namespaces,extra}=selectProfile(process.argv.slice(2))
const overlays=bulk && !standard && !upstream
const graph=overlays && !stock
const decimal=bulk&&!stock&&!upstream
const root = resolve(upstream ? (process.env.JTS_BUILD_DIR||'target/jts-build/'+upstream+'/package') : stock&&standard ? 'target/stock-standard' : profile ? 'target/'+profile : stock ? 'target/stock-graph/target/native' :
  baseline ? 'target/baseline/target/native' : native ? 'target/native' : 'target/auto')
generator().write(root, profile || upstream ? ['PreparedGeometry','STRtree'] : undefined)
if (decimal || upstream) writeFileSync(resolve(root,'src/main/java/poc/DecimalParser.java'),readFileSync('tools/DecimalParser.java'))
if (overlays) writeFileSync(resolve(root,'src/main/java/poc/RobustOverlay.java'),readFileSync('tools/RobustOverlay.java'))
if (stock && !standard) {
  // Serve a control package with identical JS without replacing the main build.
  const pkg = JSON.parse(readFileSync('package.json','utf8'))
  pkg.version += '-stock'
  pkg.files=pkg.files.filter(f=>!f.startsWith('target/')).concat(['target/native/index.js','target/native/target/wasm/jts.wasm','target/native/target/wasm/runtime.mjs'])
  delete pkg.exports['./api.json']
  pkg.exports['./jts.wasm']='./target/native/target/wasm/jts.wasm'
  writeFileSync('target/stock-graph/package.json',JSON.stringify(pkg,null,2)+'\n')
  for (const file of pkg.files.filter(f=>!f.startsWith('target/'))) {
    writeFileSync(resolve('target/stock-graph',file),readFileSync(file,'utf8').replaceAll('target/engine/','target/native/'))
  }
}
if (baseline) writeFileSync('target/baseline/index.js', "export {init} from './target/native/index.js'\n")
const inventory = execFileSync('java', ['-cp', jar, 'tools/Scan.java', ...(upstream?['--surface',...accessArgs]:[])], {encoding:'utf8'})
const bases = new Map(), access = new Map()
const methods = [], fields=[], typeList=[], abstract=[], hooks=[]
for (const line of inventory.trimEnd().split(/\r?\n/)) {
  const [kind, owner, name, result, params, reason] = line.split('\t')
  if(kind==='access'){
    access.set(owner,{visibility:name,bases:result.split(','),abstract:params==='abstract',constructors:[]})
  }else if(kind==='factory'){
    access.get(owner).constructors.push({visibility:name,signature:result})
  }else if (kind === 'type') {
    bases.set(owner, name.split(','))
    typeList.push({owner,kind:result,bases:name.split(',')})
  }else if(kind==='field')fields.push({owner,name,result,stat:params==='static',readonly:reason==='final'})
  else if(kind==='callback'||kind==='hook')(kind==='hook'?hooks:abstract).push({owner,name,result,params:params?params.split(','):[]})
  else methods.push({kind, owner, name, result, params: params ? params.split(',') : [], reason})
}

// These Java values remain in Wasm. Generic parameters cannot be recovered reliably
// from JTS's raw collections, so callers choose the element type at extraction.
const object = 'java.lang.Object'
for (const [name, parents] of Object.entries({
  'java.lang.Object': [], 'java.util.Collection': [], 'java.util.List': ['java.util.Collection'],
  'java.util.Iterator': [], 'java.util.EnumSet': ['java.util.Collection']
})) bases.set(name, [...new Set([name, ...parents, object])])

const scalars = {
  void: 'void', double: 'number', float: 'number', int: 'number', boolean: 'boolean',
  'java.lang.String': 'string', 'int[]': 'Int32Array', 'byte[]': 'Int8Array',
  'double[]': 'Float64Array', 'float[]': 'Float32Array', 'java.lang.String[]': 'string[]'
}
if(upstream){
  Object.assign(scalars,{char:'number',byte:'number',long:'bigint'})
  bases.set('java.util.ArrayList',['java.util.ArrayList','java.util.List','java.util.Collection',object])
  for(const t of ['java.lang.Comparable','java.util.Comparator','java.lang.Throwable','java.lang.Exception',
    'java.io.PrintStream','java.io.InputStream','java.io.OutputStream','java.io.Reader','java.io.Writer',
    'java.lang.StringBuffer','java.lang.Class'])bases.set(t,[t,object])
  bases.set('double[]',['double[]'])
}
const element = t => t.endsWith('[]') ? t.slice(0,-2) : t
const isArray = t => t.endsWith('[]') && !Object.hasOwn(scalars,t) && (!upstream||t!=='double[][]')
const is = (t, base) => bases.get(t)?.includes(base)
const isGeom = t => is(t, 'geom.Geometry') || t === 'geom.Puntal' ||
  (native && (t === 'geom.Polygonal' || t === 'geom.Lineal'))
const isPrepared = t => is(t, 'geom.prep.PreparedGeometry')
const java = t => scalars[t] || t==='double[][]' || t.startsWith('java.') ? t : 'org.locationtech.jts.' + t.replaceAll('$','.')
const wrapper = t => scalars[t] ? t : isArray(t) ? wrapper(element(t)) + '[]'
  : isGeom(t) ? 'Bridge' : isPrepared(t) ? 'Prepared' : 'Handle'
const id = t => t.replaceAll('.', '_').replaceAll('[]', 'Array')
const inputs = m => m.kind === 'instance' ? [m.owner, ...m.params] : m.params

const plan=upstream && factoryPlan({methods,bases,access})
const support=upstream && adapters({root,bases,methods,java,jar,plan})
function exclude(m) {
  if (m.reason && (!upstream || m.reason !== 'deprecated')) return m.reason
  if (profile && !namespaces.some(p=>matches(m.owner,p))) return 'outside profile'
  const portable=upstream && (/^(io\.gml2\.(GMLWriter|GMLConstants)|io\.(WKT|WKBHex)FileReader|util\.Stopwatch)$/.test(m.owner)
    || (m.owner==='util.Debug'&&['toLine','equals','hasSegment'].includes(m.name))
    || (m.owner==='util.Memory'&&['newInstance','format','round'].includes(m.name)))
  if (!portable && (/^(awt\.|io\.(gml2\.|kml\.KMLReader|.*FileReader)|util\.(Debug|Memory|Stopwatch|TestBuilderProxy))/.test(m.owner)
      || m.name === 'main')) {
    if(!upstream)return 'platform or diagnostic API'
    if(m.owner.startsWith('awt.'))return 'Java AWT'
    if(m.owner.startsWith('io.gml2.'))return 'GML SAX parser'
    if(m.owner==='io.kml.KMLReader')return 'KML XML parser'
    if(m.owner==='util.TestBuilderProxy')return 'desktop TestBuilder'
    if(m.owner==='util.Memory')return 'JVM heap metrics'
    if(m.name==='main')return 'command line entry point'
    return 'JVM diagnostics'
  }
  if (!upstream && is(m.owner, 'java.lang.Throwable')) return 'exception class'
  if (!upstream && m.result === 'void' && m.params.some(t => t.endsWith('[]'))) return 'array write-back'
  for (const t of [...m.params, m.result]) {
    if (!scalars[t] && !bases.has(element(t))) return 'unsupported type ' + t
  }
}
for (const m of methods) {
  if(upstream && m.reason==='deprecated')m.deprecated=true
  m.reason = exclude(m)
}
const callbacks=Object.groupBy(abstract,m=>m.owner)
for(const group of Object.values(callbacks)){
  const reason=group.map(m=>exclude(m)).find(Boolean)
  if(reason)for(const m of group)m.reason=reason
}
for(const f of fields){
  if(f.owner.startsWith('awt.')&&!scalars[f.result]) f.reason=upstream?'Java AWT':'platform object'
  else if(!scalars[f.result]&&!bases.has(element(f.result))) f.reason='unsupported type '+f.result
}

// Close over return types so instance methods are only emitted for obtainable receivers.
const known = new Set()
function include(t) {
  for (const base of bases.get(element(t)) ?? []) known.add(base)
}
for (const t of bases.keys()) if (isGeom(t) || isPrepared(t)) include(t)
include('java.util.List')
if(upstream){
  for(const t of ['java.util.ArrayList','java.io.Reader','java.io.Writer','java.io.InputStream',
    'java.io.OutputStream','java.io.PrintStream','java.lang.StringBuffer','java.lang.Class'])include(t)
  known.add('double[]')
  for(const helper of support.helpers)include(helper.result)
  // A self-referential constructor can start with a null predecessor.
  for(const m of methods)if(!m.reason&&m.kind==='new'&&m.params.includes(m.owner))include(m.owner)
}
for(const f of fields)if(f.stat&&!f.reason)include(f.result)
for(const [t,group] of Object.entries(callbacks))if(!group[0].reason)include(t)
function discoverReceivers(){
  let before
  do {
    before = known.size
    for (const m of methods) {
      if (m.reason || !inputs(m).every(t => scalars[t] || known.has(element(t)))) continue
      include(m.result)
      // Static factories can return the owner through a supertype, e.g.
      // AxisPlaneCoordinateSequence.projectToXY returns CoordinateSequence.
      if(upstream && m.kind==='static' && m.result!==object && is(m.owner,m.result))include(m.owner)
    }
  } while (before !== known.size)
}
discoverReceivers()
if(upstream){
  for(const [owner,group] of Object.entries(Object.groupBy(hooks,m=>m.owner))){
    if(known.has(owner)||group.some(exclude))continue
    callbacks[owner]=group
    include(owner)
  }
  discoverReceivers()
}
for (const m of methods) {
  const missing = inputs(m).find(t => !scalars[t] && !known.has(element(t)))
  if (!m.reason && missing) m.reason = 'no producer for ' + missing
}

const selected = methods.filter(m => !m.reason)
for(const path of extra??[])if(!selected.some(m=>matches(m.owner,path)))
  throw Error('No callable JTS members for '+path+'. Check spelling and include required producer classes.')
const owners = new Set(selected.map(m => m.owner))
for(const f of fields)if(!f.reason){
  if(!f.stat&&!known.has(f.owner))f.reason='no producer for '+f.owner
  else owners.add(f.owner)
}
for(const [t,group] of Object.entries(callbacks))if(!group[0].reason)owners.add(t)
if(upstream)for(const t of typeList)if(t.kind==='interface'&&isGeom(t.owner))owners.add(t.owner)
const arrays=arrayBridge()
const docs = await documentation(selected, root)
if (standard && decimal) edit('JTS-NOTICES.txt',s=>'Modified JTS WKTReader uses host decimal conversion for numeric ordinates.\n'+s)
if (graph) edit('JTS-NOTICES.txt', s =>
  'Includes modified JTS Core EdgeRing, MonotoneChainIndexer, GeometryGraph and MCIndexNoder for overlay allocation reduction.\n' +
  'ConvexHull and TopologyPreservingSimplifier use JVM-style traversal. PolygonizeGraph visits directed edges in insertion order.\n' +
  'CGAlgorithmsDD supports optional adaptive orientation tests and rational line intersections.\n' +
  'Area, Polygon and GeometryCollection support optional exact area accumulation.\n' +
  'PrecisionModel, RobustLineIntersector, HotPixel, HotPixelIndex, SnapRoundingNoder and SnapRoundingIntersectionAdder support optional exact grid rounding.\n' +
  'WKTReader uses host decimal conversion for numeric ordinates.\n' + s)
const groups = Object.groupBy(selected, m => m.owner + '.' + m.name)
const tree = Object.create(null)
if(upstream)for(const t of owners){
  let branch=tree
  for(const key of t.split('.'))branch=branch[key]??=Object.create(null)
}
const javaMethods = []
const helpers = new Map()
function wrap(t, expr) {
  if (scalars[t]) return expr
  if (isArray(t)) return 'out_' + id(t) + '(' + expr + ')'
  return 'wrap' + wrapper(t) + '(' + expr + ')'
}
function unwrap(t, expr) {
  if (scalars[t]) return expr
  if (isArray(t)) return 'in_' + id(t) + '(' + expr + ')'
  if(upstream && support.opaque.has(t))return expr+'.value'
  const field = isGeom(t) ? 'geom' : isPrepared(t) ? 'prepared' : 'value'
  return '((' + java(t) + ') ' + expr + '.' + field + ')'
}
function arrayHelpers(t) {
  if (!isArray(t) || helpers.has(t) || t==='double[][]') return
  const el = element(t), j = java(el), w = wrapper(el)
  helpers.set(t, `
    private static ${j}[] in_${id(t)}(Object[] values) {
        ${j}[] result = new ${j}[values.length];
        for (int i = 0; i < result.length; i++) {
            ${w} v = (${w}) values[i];
            if (v != null) result[i] = ${unwrap(el, 'v')};
        }
        return result;
    }
    private static ${w}[] out_${id(t)}(${j}[] values) {
        if (values == null) return null;
        ${w}[] result = new ${w}[values.length];
        for (int i = 0; i < result.length; i++) result[i] = ${wrap(el, 'values[i]')};
        return result;
    }`)
}
function ts(t, out = false) {
  if(t==='double[][]')return 'Float64Array[]'
  if (scalars[t]) return scalars[t]
  if (isArray(t)) return '(' + ts(element(t), out) + (out ? ' | null' : '') + ')[]'
  if (native && owners.has(t) && t !== 'geom.Geometry' && t !== 'geom.prep.PreparedGeometry')
    return 'Jts_' + id(t)
  if (isGeom(t)) return 'Geometry'
  if (isPrepared(t)) return 'PreparedGeometry'
  const tags = out ? bases.get(t).filter(b => bases.has(b)) : [t]
  return 'JtsHandle<' + tags.map(b => JSON.stringify(b)).join(' | ') + '>'
}
const aliases=upstream && planAliases(groups,JSON.parse(readFileSync('tools/jts-aliases.json')),upstream)
for (const [i,m] of selected.entries()) {
  const group = groups[m.owner + '.' + m.name]
  let key = m.name
  if(upstream){
    key=aliases.get(m).key
    if(aliases.get(m).natural)m.naturalPath=m.owner+'.'+m.name
  }else if (group.length > 1) {
    key += m.params.length
    // Keep existing arity aliases when an adapted overload is added.
    const same = group.filter(x => x.params.length === m.params.length)
    if (same.length > 1 && (m.adapter || same.filter(x=>!x.adapter).length !== 1))
      key += '_' + m.params.map(t => id(t.split('.').at(-1))).join('_')
  }
  const path = m.owner.split('.')
  let parent = tree
  for (const part of path) parent = parent[part] ??= Object.create(null)
  if (Object.hasOwn(parent, key)) throw Error('Duplicate ' + m.owner + '.' + key)
  m.path = m.owner + '.' + key
  const args = inputs(m)
  for (const t of [...args, m.result]) arrayHelpers(t)
  const vals = args.map((t,k)=>{
    const expr=unwrap(t,'p'+k)
    return upstream && m.kind==='new' && m.owner===t?'(p'+k+'==null?null:'+expr+')':expr
  })
  const target = upstream && support.calls.get(m) || (m.kind === 'new' ? 'new ' + java(m.owner)
    : (m.kind === 'static' ? java(m.owner) : vals.shift()) + '.' + m.name)
  const call = target + '(' + vals.join(', ') + ')'
  const params = args.map((t,k) => wrapper(t) + ' p' + k).join(', ')
  const sym = 'j' + i
  if(upstream && args.includes('double[][]'))arrays.matrix(sym,args.indexOf('double[][]'))
  const copy=upstream && arrays.method({m,args,sym,call,params,java,wrapper,wrap,unwrap})
  javaMethods.push(copy || `    @JSExport public static ${wrapper(m.result)} ${sym}(${params}) throws Exception {
        ${m.result === 'void' ? '' : 'return '}${wrap(m.result, call)};
    }`)
  const tsArgs = args.map((t,k) => m.parameterNames[k] + ': ' + ts(t))
  const nonNull = native && ((m.owner === 'geom.GeometryFactory' && m.name.startsWith('create')) ||
    (m.owner === 'geom.Geometry' && ['buffer','union','intersection','difference','symDifference','getFactory'].includes(m.name)))
  const nullable = !nonNull && m.kind !== 'new' && (!scalars[m.result] || m.result.endsWith('[]') || m.result === 'java.lang.String')
  parent[key] = { sym, docs: docs.declarations.get(m), declaration: '(' + tsArgs.join(', ') + '): ' + ts(m.result,true) + (nullable ? ' | null' : '') }
}

// A small set of explicit conversions makes Java collections and opaque Object
// payloads useful without guessing their erased element types.
tree.values = Object.create(null)
function conversion(name, input, output, expression, nullable = false) {
  const sym = 'value_' + name
  arrayHelpers(input)
  arrayHelpers(output)
  javaMethods.push(`    @JSExport public static ${wrapper(output)} ${sym}(${wrapper(input)} value) {
        return ${wrap(output, expression)};
    }`)
  tree.values[name] = {
    sym,
    declaration: '(value: ' + ts(input) + '): ' + ts(output, true) + (nullable ? ' | null' : '')
  }
}
if(upstream){
  support.emit({tree,javaMethods,wrapper,unwrap,wrap,ts})
  conversion('reader','java.lang.String','java.io.Reader','new java.io.StringReader(value)')
  conversion('writer','java.lang.String','java.io.Writer','new java.io.StringWriter().append(value)')
  conversion('text','java.io.Writer','java.lang.String','value.value.toString()')
  conversion('stringBuffer','java.lang.String','java.lang.StringBuffer','new StringBuffer(value)')
  conversion('stringValue','java.lang.StringBuffer','java.lang.String','value.value.toString()')
  conversion('inputStream','byte[]','java.io.InputStream','new java.io.ByteArrayInputStream(value)')
  conversion('outputStream','int','java.io.OutputStream','new java.io.ByteArrayOutputStream(value)')
  conversion('bytes','java.io.OutputStream','byte[]','((java.io.ByteArrayOutputStream)value.value).toByteArray()')
  conversion('printStream','java.io.OutputStream','java.io.PrintStream','new java.io.PrintStream((java.io.OutputStream)value.value)')
  conversion('geometryClass','geom.Geometry','java.lang.Class','value.geom.getClass()')
  javaMethods.push('    @JSExport public static Handle value_matrix(int size) { return wrapHandle(new double[size][]); }')
  javaMethods.push('    @JSExport public static void setRow(Handle matrix, int index, double[] row) { ((double[][])matrix.value)[index] = row; }')
}
const list = 'java.util.List', collection = 'java.util.Collection'
for (const [label, t] of [['Geometries','geom.Geometry'], ['Coordinates','geom.Coordinate'], ['Objects',object]]) {
  conversion('listOf' + label, t + '[]', list,
    'new java.util.ArrayList<>(java.util.Arrays.asList(' + unwrap(t + '[]', 'value') + '))')
  conversion('to' + label, collection, t + '[]',
    '((java.util.Collection<?>) value.value).toArray(new ' + java(t) + '[0])')
}
conversion('size', collection, 'int', '((java.util.Collection) value.value).size()')
conversion('boxGeometry', 'geom.Geometry', object, 'value.geom')
conversion('asGeometry', object, 'geom.Geometry', '(Geometry) value.value')
conversion('boxInt', 'int', object, 'Integer.valueOf(value)')
conversion('asInt', object, 'int', '((Integer) value.value).intValue()')
conversion('hasNext', 'java.util.Iterator', 'boolean', '((java.util.Iterator) value.value).hasNext()')
conversion('next', 'java.util.Iterator', object, '((java.util.Iterator) value.value).next()', true)

const dispatch = dispatcher({ bases, scalars, element, inputs, java, groups, wrapper, check:support?.check })
dispatch.aliases(tree)
const surface=upstream && surfaceBindings({fields,callbacks,tree,owners,ts,java,wrapper,wrap,unwrap,arrayHelpers,javaMethods})
const classes = native && nativeBindings({ surface, owners, selected, bases, tree, groups, java, wrapper, dispatch, id, bulk })
const checks = (kind, field) => dispatch.javaChecks(kind, field) + (native ? classes.javaType(kind,field) : '')

function render(obj, types, depth = 1, prefix = '') {
  const pad = '  '.repeat(depth)
  const ctor = native && types && classes.constructors.get(prefix.slice(0,-1))
  const extra = ctor ? ctor.split('\n').map(s => pad + s).join('\n') + '\n' : ''
  return '{\n' + extra + Object.entries(obj).map(([name, v]) => {
    const path = prefix + name
    const indent = text => text ? text.split('\n').map(s => pad + s).join('\n') + '\n' : ''
    if (typeof v.expression === 'string') {
      return types ? v.declarations.map(d => indent(d.docs) + pad + name + d.declaration).join('\n') :
        pad + name + ': ' + v.expression
    }
    const value = typeof v.sym === 'string' ? (types ? v.declaration : ': exports.' + v.sym) : ': ' + render(v,types,depth+1,path + '.')
    return (types ? indent(typeof v.sym === 'string' ? v.docs : docs.classes.get(path)) : '') + pad + name + value
  }).join(types ? '\n' : ',\n') + '\n' + pad.slice(2) + '}'
}
const append = `
${upstream ? `
    @JSExport public static void __enableOverlayNG() {
        System.setProperty("jts.overlay", "ng");
    }
` : ''}
${decimal ? readFileSync('tools/decimal.java.inc','utf8') : ''}${graph ? `
    @JSExport public static void __enableRobustGrid() {
        org.locationtech.jts.algorithm.ExactGrid.enabled = true;
    }
    @JSExport public static void __enableRobustIntersection() {
        org.locationtech.jts.algorithm.CGAlgorithmsDD.robustIntersection = true;
    }
    @JSExport public static void __enableRobustArea() {
        org.locationtech.jts.algorithm.ExactArea.enabled = true;
    }
    @JSExport public static void __enableRobustOrientation() {
        org.locationtech.jts.algorithm.CGAlgorithmsDD.robustOrientation = true;
    }
` : ''}
${bulk ? readFileSync('tools/bulk.java.inc','utf8') + (overlays ? readFileSync('tools/overlay.java.inc','utf8') : '') : ''}${checks('Bridge', 'geom')}
    public static final class Handle {
${checks('Handle', 'value')}
        private final Object value;
        private Handle(Object value) { this.value = value; }
    }
    private static Handle wrapHandle(Object v) { return v == null ? null : new Handle(v); }
    private static Bridge wrapBridge(Geometry v) { return v == null ? null : new Bridge(v); }
    private static Prepared wrapPrepared(org.locationtech.jts.geom.prep.PreparedGeometry v) {
        return v == null ? null : new Prepared(v);
    }
${[...helpers.values()].join('\n')}
${javaMethods.join('\n')}
}\n`
function edit(file, fn) {
  const path = resolve(root,file)
  writeFileSync(path, fn(readFileSync(path,'utf8')))
}
edit('src/main/java/poc/Bridge.java', s => s
  .replace('import org.locationtech.jts.geom.Geometry;', bulk ? 'import org.locationtech.jts.geom.*;' : 'import org.locationtech.jts.geom.Geometry;')
  .replace('public static final class Prepared {',
  'public static final class Prepared {' + checks('Prepared', 'prepared'))
  .trimEnd().slice(0,-1) + append)
// Keep all curated helpers whose names are absent from the generated API.
// For shared names such as buffer, use the full overloads and their Javadocs.
const geometryExtras = []
function curatedTypes(s) {
  if (!native) return s
  return s.replace(/export interface (Geometry|PreparedGeometry) {\n([^}]*)}/g, (_,type,body) => {
    const owner = type === 'Geometry' ? 'geom.Geometry' : 'geom.prep.PreparedGeometry'
    const extras = body.trimEnd().split('\n').filter(line => {
      const name = line.trim().split('(')[0]
      if (groups[owner + '.' + name]) return false
      if (type !== 'Geometry') throw Error('Unbound helper ' + name)
      geometryExtras.push(name)
      return true
    })
    return extras.length ? 'export interface ' + type + ' {\n' + extras.join('\n') + '\n}' : ''
  })
}
let bulkTypes=bulk ? readFileSync('tools/bulk.d.ts','utf8') : ''
if(standard || upstream){
  const start=bulkTypes.indexOf('/** Immutable polygon regions')
  const end=bulkTypes.indexOf('  /** Read WKB')
  if(start<0||end<start)throw Error('Review the standard declarations')
  bulkTypes=bulkTypes.slice(0,start)+'export interface Engine {\n'+bulkTypes.slice(end)
}
const declarations = curatedTypes(readFileSync(resolve(root,'index.d.ts'),'utf8')) +
  bulkTypes
edit('index.js', s => {
  const runtime = readFileSync('tools/overloads.mjs', 'utf8') + '\n'
  if (graph) s = s.replace('import.meta.url)) {','import.meta.url), { robustOrientation = false, robustArea = false, robustIntersection = false, robustGrid = false } = {}) {')
    .replace('  const source = url.protocol', `  if (typeof robustOrientation !== 'boolean') throw TypeError('Expected boolean robustOrientation')
  if (typeof robustArea !== 'boolean') throw TypeError('Expected boolean robustArea')
  if (typeof robustIntersection !== 'boolean') throw TypeError('Expected boolean robustIntersection')
  if (typeof robustGrid !== 'boolean') throw TypeError('Expected boolean robustGrid')
  const source = url.protocol`)
    .replace('  return { read:', '  if (robustOrientation) exports.__enableRobustOrientation()\n  if (robustArea) exports.__enableRobustArea()\n  if (robustIntersection) exports.__enableRobustIntersection()\n  if (robustGrid) exports.__enableRobustGrid()\n  return { read:')
  if(upstream)s=s.replace("init(url = new URL('./target/wasm/jts.wasm', import.meta.url)) {", `init(url, options) {
  if (url && typeof url === 'object' && !(url instanceof URL) && !(url instanceof WebAssembly.Module)
      && !(url instanceof ArrayBuffer) && !ArrayBuffer.isView(url)) {
    if (options !== undefined) throw TypeError('Pass engine options only once')
    options = url
    url = undefined
  }
  if (options !== undefined) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw TypeError('Expected engine options')
    for (const key of Object.keys(options)) {
      if (key.startsWith('robust')) throw TypeError('Numerical options require the experimental package')
      if (key !== 'overlay') throw TypeError('Unknown engine option ' + key)
    }
  }
  const overlay = options?.overlay
  if (overlay !== undefined && overlay !== 'default' && overlay !== 'ng') throw TypeError('Expected overlay "default" or "ng"')
  if (url === undefined) url = new URL('./target/wasm/jts.wasm', import.meta.url)`)
    .replace('const { exports } = await load(source, { installImports })',()=>
      `const { exports: rawExports } = await load(source, { installImports })
  if (overlay === 'ng') rawExports.__enableOverlayNG()`+arrays.install())
  const source = s.replace('return { read:', () => 'return { jts: ' + render(tree,false) + ', read:')
  if (!native) return runtime + source
  const parts=overlays ? ['bulk','overlay-sources','grid-repair','contact-nodes','small-restore'] : ['bulk']
  const extensions = bulk ? parts.map(name=>readFileSync(`tools/${name}.mjs`,'utf8')).join('\n') + '\n' : ''
  let adapter = readFileSync('tools/native-runtime.mjs','utf8')
    .replace('  return api',()=> (overlays ? readFileSync('tools/native-overlay.inc','utf8') : '')+'  return api')
  if(upstream)adapter=adapter.replace('overlayArea, robustOverlay)', 'overlayArea, robustOverlay, surface, copies)')
    .replace('if (Array.isArray(value)) return value.map(unwrap)',`if (Array.isArray(value)) {
      const converted=value.map(unwrap)
      copies.set(converted,next=>{for(let i=0;i<next.length;i++)value[i]=wrap(next[i])})
      return converted
    }`)
    .replace('  return api',()=>surface.install+'  return api')
  return runtime + extensions + (bulk ? adapter.replace('  return api', '  installBulk(api, unwrap)\n  return api') : adapter) + '\n' +
    source.replace('return { jts:', 'return nativeAPI({ jts:').replace(/ }\s*}\s*$/, () => ' },' + classes.rows + ',' + JSON.stringify(geometryExtras) + (overlays ? ',exports.__overlayArea,exports.__robustOverlay' : upstream?',undefined,undefined,exports,copies':'') + ')\n}\n')
})
writeFileSync(resolve(root,'index.d.ts'), declarations.replace('npm run generate', native ? 'npm run build:native' : 'npm run build:auto')
  .replace('export function init(url?: URL)', graph ? `export interface EngineOptions {
  /** Use rescaling and exact fallback for finite XY orientation tests. Defaults to false. */
  robustOrientation?: boolean
  /** Accumulate finite XY polygon and ring areas exactly before rounding. Defaults to false. */
  robustArea?: boolean
  /** Round exact XY line intersections once. Pair with robustOrientation for segment tests. */
  robustIntersection?: boolean
  /** Round fixed-grid coordinates and crossings using the supplied binary64 grid. Defaults to false. */
  robustGrid?: boolean
}
export function init(url?: URL | WebAssembly.Module, options?: EngineOptions)` : upstream ? `export interface EngineOptions {
  /** Use JTS OverlayNG for this engine's geometry overlays. Omit to keep JTS defaults. */
  overlay?: 'default' | 'ng'
}
/** Initialize an isolated engine with optional Wasm source and overlay selection. */
export function init(...args: [options: EngineOptions] | [url?: URL | (WebAssembly.Module & {overlay?: never}), options?: EngineOptions])` : standard ? 'export function init(url?: URL | WebAssembly.Module)' : 'export function init(url?: URL)')
  .replace('export interface Engine {', () => `${native ? classes.definitions + '\n' : ''}declare const jtsClass: unique symbol
export interface JtsHandle<T extends string> { readonly [jtsClass]: Record<T, true> }
export interface Engine {
  jts: ${render(tree,true,2)}`))
const overloaded = Object.values(groups).filter(group => group.length > 1)
const coverage = { ...docs.report, overloads: overloaded.length,
  overloadSignatures: overloaded.flat().length,
  sameArityGroups: overloaded.filter(group => new Set(group.map(m => inputs(m).length)).size < group.length).length }
console.log(coverage)
writeFileSync(resolve(root, 'documentation.json'), JSON.stringify(coverage, null, 2) + '\n')
if(upstream){
  for(const t of typeList){
    if(owners.has(t.owner))t.path=t.owner
    else t.reason='no exposed members'
  }
  writeFileSync(resolve(root,'access.json'),JSON.stringify(plan,null,2)+'\n')
  writeFileSync(resolve(root,'surface.json'),JSON.stringify({types:typeList,fields,callbacks}))
}
writeFileSync(resolve(root,'inventory.json'), JSON.stringify(methods))
const catalog = methods.map(m => [m.kind, m.owner + '.' + m.name + '(' + m.params.join(',') + ')',
  m.result, m.path ?? '-', m.reason ?? '-'].join('\t'))
writeFileSync(resolve(root,'api.tsv'), ['kind\tsignature\treturn\tpath\tskipped', ...catalog].join('\n') + '\n')
const { name: packageName, engines, types, version } = JSON.parse(readFileSync('package.json', 'utf8'))
writeFileSync(resolve(root,'package.json'), JSON.stringify({
  sideEffects:false, name: packageName+'-'+(profile || (native ? 'native' : 'auto')), version: bulk ? version : native ? '0.5.0' : '0.4.0', private: true, type: 'module',
  files: ['index.js', 'index.d.ts', 'target/wasm/jts.wasm', 'target/wasm/runtime.mjs', 'JTS-NOTICES.txt'], engines, types, exports:'./index.js'
}, null, 2) + '\n')
writeFileSync(resolve(root,'README.md'), profile ? '# JTS Wasm '+profile+'\n\nGenerated namespaces: '+namespaces.join(', ')+'. Includes WKT, WKB, GeoJSON geometry, prepared geometry and STRtree. '+(standard?(stock?'Unmodified control.':'Uses the JTS geometry algorithms with host WKT decimal conversion.'):'Includes validated overlays.')+' See index.d.ts for the available API.\n' : upstream ? '# Internal JTS generator output\n' : readFileSync(native ? 'docs/research/NATIVE.md' : 'docs/research/AUTO.md','utf8'))
console.log('Generated', selected.length, 'of', methods.length, 'members,', new Set(selected.map(m=>m.owner)).size, 'classes')
if (!process.argv.includes('--generate-only')) {
  if(upstream){
    support.compile()
    compilePlugins(resolve(root,'target/classes'))
    if(!lock.development)mapReleasedPlatform(resolve(root,'target/classes'))
  }
  if (upstream?.endsWith('-SNAPSHOT') && lock.development)
    execFileSync(process.execPath,['tools/snapshot-dev.mjs',upstream,root],{stdio:'inherit'})
  else execFileSync('mvn', ['-B','-ntp','process-classes','-Dpoc.source=' + resolve(root,'src/main/java'),
    '-Dpoc.output=' + resolve(root,'target'), ...(upstream ? ['-Dpoc.graphJar='+jar] : decimal ? ['-Dpoc.graphJar=' + graphJar(root,docs.archive,standard)] : [])],{stdio:'inherit'})
  // TeaVM 0.17.1 unconditionally recompiles non-URL inputs. Bypass only
  // that compilation for a structured-cloned module. Keep TeaVM's import
  // setup, builtins detection, memory allocation and instantiation intact.
  if (bulk) edit('target/wasm/runtime.mjs', source=>{
    const marker = 'if(typeof e!=="string"){return await WebAssembly.compile(e,{builtins:["js-string"]})}'
    const guard = 'if(e instanceof WebAssembly.Module)return e;'
    if (source.split(marker).length!==2) throw Error('Review TeaVM loader before enabling module sharing')
    const notice = '// jts-wasm modified this TeaVM loader to reuse compiled Wasm modules. See NOTICE.\n'
    return source.startsWith(notice) ? source : notice + source.replace(marker,guard+marker)
  })
  const api = await (await import(pathToFileURL(resolve(root,'index.js')))).init()
  if (native) {
    const { GeometryFactory, Coordinate, Polygon } = api.jts.geom
    const point = new GeometryFactory().createPoint(new Coordinate(3,4))
    if (point.getX() !== 3 || !(point.buffer(2,8) instanceof Polygon)) throw Error('Invalid native module')
  }
  if (api.jts.geom.Geometry.getArea(api.read('POINT (0 0)')) !== 0) throw Error('Invalid generated module')
}
