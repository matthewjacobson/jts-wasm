import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve, delimiter } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { jar,version } from '../../tools/bindings.mjs'
import { families,sample } from './cases.mjs'

const seed = Number(process.env.JTS_SEED ?? 712380)
const trials = Number(process.env.JTS_TRIALS ?? 100)
const selected = process.argv.includes('--ties') ? ['simplifyTies'] : process.env.JTS_FAMILY?.split(',') ?? families
assert.equal(selected.length,new Set(selected).size)
for (const name of selected) assert([...families,'simplifyTies'].includes(name),'Unknown family '+name)
const pkg = resolve(process.env.JTS_PACKAGE ?? '.')
const {init} = await import(pathToFileURL(pkg+(process.env.JTS_PACKAGE?'/index.js':'/target/native/index.js')))
const {jts,read} = await init()
const root = process.argv.includes('--ties') ? 'target/random-ties' : 'target/random'
mkdirSync(root,{recursive:true})
assert(Number.isSafeInteger(trials) && trials>0 && Number.isInteger(seed) && seed>=0 && seed+trials<=2**32)
assert.equal(version,'1.20.0')
const hash = path=>createHash('sha256').update(readFileSync(path)).digest('hex')
assert.equal(hash(jar),'6a783d8f9dba3d3cf7265435f134402f63c05838aa6cbcc4297ad3a5b2842baf')
const reference = process.argv.includes('--patched') ? (process.env.JTS_GRAPH_JAR ?? 'target/native/graph/jts-core-graph.jar') : jar
execFileSync('javac',['-cp',jar,'-d',root,'bench/random/RandomOracle.java'])

function run(family,[text,other],tol) {
  const g = read(text)
  switch (family) {
    case 'twoPointHull':
    case 'cloudHull': return g.convexHull()
    case 'pointUnion':
    case 'pointIntersection': return jts.operation.overlayng.OverlayNG.overlay(g,read(other),family==='pointUnion'?2:1)
    case 'dissolve': return jts.dissolve.LineDissolver.dissolve(g)
    case 'polygonize': {
      const p = new jts.operation.polygonize.Polygonizer()
      p.add(g)
      return p.getGeometry()
    }
    case 'triangles': {
      const d = new jts.triangulate.DelaunayTriangulationBuilder()
      d.setSites(g)
      return d.getTriangles(g.getFactory())
    }
    case 'polygonUnion': return g.union()
    case 'simplifyCrowded':
    case 'simplifyTies':
    case 'simplifyFan':
    case 'simplifyTracks':
    case 'simplifyRings': return jts.simplify.TopologyPreservingSimplifier.simplify(g,tol)
    default: throw Error(family)
  }
}

const stats = {
  version:JSON.parse(readFileSync(pkg+'/package.json')).version,
  wasmSHA256:hash(pkg+'/target/native/target/wasm/jts.wasm'),
  reference:reference===jar?'stock':'patched', referenceSHA256:hash(reference), java:execFileSync('java',['--version'],{encoding:'utf8'}).split('\n')[0],
  node:process.version,seed,trials, families:{}
}
const examples = {}
const failures = []
const increment = (a,k)=>a[k]=(a[k]??0)+1
for (const family of selected) {
  const summary = stats.families[family] = {parity:{},jvmPermutation:{},wasmPermutation:{},jvmRepeat:{},wasmRepeat:{},issues:{}}
  const inputs = []
  const rows = []
  for (let i=0;i<trials;i++) {
    const s = sample(family,seed+i)
    if (JSON.stringify(s).includes('NaN')) throw Error('Invalid sample '+s.seed)
    inputs.push(s)
    const data = [family,s.seed,s.tolerance]
    for (const pair of [s.original,s.permuted]) {
      try {
        const calc = ()=>Buffer.from(run(family,pair,s.tolerance).toWKB()).toString('base64')
        const result = calc()
        const repeat = calc()
        data.push(...pair,result,repeat===result?'':repeat)
      } catch (e) { console.error(s); throw e }
    }
    rows.push(data.join('\t'))
  }
  const outputs = execFileSync('java',['-cp',root+delimiter+reference,'RandomOracle'],{
    input:rows.join('\n')+'\n',encoding:'utf8',maxBuffer:96*1024*1024
  }).trimEnd().split(/\r?\n/)
  assert.equal(outputs.length,trials*2)
  for (const [i,line] of outputs.entries()) {
    const s = inputs[i>>1]
    const [id,key,parity,jvmRepeat,wasmRepeat,jvmCheck,wasmCheck,jvmOrder,wasmOrder,jvm,wasm] = line.split('\t')
    assert.equal(+id,s.seed)
    assert.equal(key,i%2?'permuted':'original')
    assert(wasm && jvm)
    increment(summary.jvmRepeat,jvmRepeat)
    increment(summary.wasmRepeat,wasmRepeat)
    increment(summary.parity,parity)
    if (jvmCheck!=='ok') increment(summary.issues,'jvm-'+jvmCheck)
    if (wasmCheck!=='ok') increment(summary.issues,'wasm-'+wasmCheck)
    if (key==='permuted') {
      increment(summary.jvmPermutation,jvmOrder)
      increment(summary.wasmPermutation,wasmOrder)
    }
    // The equal-envelope stressor deliberately reaches identity-based
    // tie breaks in the oracle. Its shape differences are diagnostic.
    const strict = family!=='simplifyTies'
    const issue = jvmCheck!=='ok' || wasmCheck!=='ok' || wasmRepeat!=='exact' ||
      (strict && (parity==='shape' || parity==='equivalent' || jvmRepeat==='shape' ||
        (family==='twoPointHull' && parity!=='exact') ||
        (key==='permuted' && (jvmOrder==='shape')!==(wasmOrder==='shape'))))
    if (issue) failures.push({family,seed:s.seed,key,parity,jvmRepeat,wasmRepeat,jvmCheck,wasmCheck})
    if (issue || parity!=='exact') {
      const label = family+'-'+parity
      const [a,b] = s[key]
      if (!examples[label] || examples[label].a.length>a.length)
        examples[label] = {family,seed:s.seed,key,tolerance:s.tolerance,a,b,jvm,wasm}
    }
  }
  console.log(family,JSON.stringify(summary))
}
stats.failures = failures.length
for (const [file,value] of Object.entries({summary:stats,examples,failures}))
  writeFileSync(root+'/'+file+'.json',JSON.stringify(value,null,2)+'\n')
console.log('Wrote',root,'with',failures.length,'failed checks')
if (failures.length) process.exitCode = 1
