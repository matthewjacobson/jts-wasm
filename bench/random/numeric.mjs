import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve, delimiter } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { jar,version } from '../../tools/bindings.mjs'
import { suites,numericSample } from './numeric-cases.mjs'

const seed = Number(process.env.JTS_SEED ?? 348001)
const trials = Number(process.env.JTS_TRIALS ?? 200)
const selected = process.env.JTS_FAMILY?.split(',') ?? Object.keys(suites)
assert.equal(selected.length,new Set(selected).size)
assert(Number.isSafeInteger(trials) && trials>0 && Number.isInteger(seed) && seed>=0 && seed+trials<=2**32)
const pkg = resolve(process.env.JTS_PACKAGE ?? '.')
const {init} = await import(pathToFileURL(pkg+(process.env.JTS_PACKAGE?'/index.js':'/target/native/index.js')))
const stock = await init()
const {read,readWKB} = stock
const robust = await init(undefined,{robustOrientation:true})
const root = 'target/numeric'
mkdirSync(root,{recursive:true})
const hash = path=>createHash('sha256').update(readFileSync(path)).digest('hex')
assert.equal(version,'1.20.0')
assert.equal(hash(jar),'6a783d8f9dba3d3cf7265435f134402f63c05838aa6cbcc4297ad3a5b2842baf')
execFileSync('javac',['-cp',jar,'-d',root,'bench/random/NumericOracle.java'])

const wkb = g=>g ? Buffer.from(g.toWKB()).toString('base64') : ''
function run({jts},op,a,b,scale) {
  try {
    switch (op) {
      case 'read': return 'G'+wkb(a)
      case 'orientation': return 'N'+jts.algorithm.Orientation.index(...a.getCoordinates())
      case 'distance': return 'N'+a.getCoordinate().distance(b.getCoordinate())
      case 'round': return 'N'+new jts.geom.PrecisionModel(scale).makePrecise(a.getCoordinate().getX())
      case 'intersection': return 'G'+wkb(a.intersection(b))
      case 'fixed': return 'G'+wkb(jts.operation.overlayng.OverlayNG.overlay(a,b,1,new jts.geom.PrecisionModel(scale)))
      default: throw Error(op)
    }
  } catch (e) { return 'E'+String(e.message ?? e).replaceAll(/\s+/g,' ') }
}
function row(family,id) {
  const {a,b,scale} = numericSample(family,id)
  const op = suites[family]
  const x=read(a.text), y=b && read(b.text)
  const u=readWKB(a.bytes), v=b && readWKB(b.bytes)
  const au=a.bytes.toString('base64'), bv=b?.bytes.toString('base64') ?? ''
  assert.equal(wkb(u),au,'WKB round trip '+family+' '+id)
  assert.equal(wkb(v),bv,'WKB round trip '+family+' '+id)
  const textResult=run(robust,op,robust.read(a.text),b && robust.read(b.text),scale)
  const binaryResult=run(robust,op,robust.readWKB(a.bytes),b && robust.readWKB(b.bytes),scale)
  return [id,op,scale,a.text,b?.text ?? '',au,bv,wkb(x),wkb(y),
    run(stock,op,x,y,scale),run(stock,op,u,v,scale),textResult,binaryResult]
}

function explain(value) {
  if (!value.startsWith('G')) return value.slice(1)
  const g = readWKB(Buffer.from(value.slice(1),'base64'))
  return {type:g.getGeometryType(),xy:[...g.toFloat64Array()]}
}
const stats = {
  version:JSON.parse(readFileSync(pkg+'/package.json')).version,
  wasmSHA256:hash(pkg+'/target/native/target/wasm/jts.wasm'),
  referenceSHA256:hash(jar),java:execFileSync('java',['--version'],{encoding:'utf8'}).split('\n')[0],
  node:process.version,seed,trials,families:{}
}
const examples = {}, failures = []
const increment = (a,k)=>a[k]=(a[k]??0)+1
const ok = new Set(['exact','order','oneUlp'])
for (const family of selected) {
  assert(Object.hasOwn(suites,family),'Unknown numeric family '+family)
  const summary = stats.families[family] = {inputs:{},wkt:{},wkb:{},robustWkt:{},robustWkb:{},independent:{}}
  const rows = Array.from({length:trials},(_,i)=>row(family,seed+i))
  const outputs = execFileSync('java',['-cp',root+delimiter+jar,'NumericOracle'],{
    input:rows.map(r=>r.join('\t')).join('\n')+'\n',encoding:'utf8',maxBuffer:64*1024*1024
  }).trimEnd().split(/\r?\n/)
  assert.equal(outputs.length,trials)
  for (const [i,line] of outputs.entries()) {
    const [id,inputs,wkt,binary,rt,rb,check,ref] = line.split('\t')
    assert.equal(+id,seed+i)
    assert(ref)
    increment(summary.inputs,inputs)
    increment(summary.wkt,wkt)
    increment(summary.wkb,binary)
    increment(summary.robustWkt,rt)
    increment(summary.robustWkb,rb)
    increment(summary.independent,check)
    // Default orientation must agree with JTS. Opt-in results must agree
    // with the exact determinant, even when the JVM gives a different sign.
    const diagnostic = (suites[family]==='orientation' && family!=='nearLine' && check==='jvmSign') ||
      (['halfGrid','largeGrid'].includes(family) && check==='intermediate') ||
      (family==='largeGrid' && check==='longLimit')
    const mismatch = (check!=='ok' && !diagnostic) || inputs!=='same' || !ok.has(wkt) || !ok.has(binary) || !ok.has(rt) || !ok.has(rb)
    if (mismatch) failures.push({family,seed:+id,inputs,wkt,binary,rt,rb,check})
    if (mismatch || check!=='ok' || wkt!=='exact' || binary!=='exact') {
      const [,,scale,a,b,,,x,y,t,u,r,s] = rows[i]
      const key = [family,inputs,wkt,binary,rt,rb,check].join('/')
      examples[key] ??= {family,seed:+id,a,b,scale,
        ...(inputs==='changed' && {wasmInputs:[x,y].filter(Boolean).map(v=>explain('G'+v))}),
        jvm:explain(ref),robustText:explain(r),robustBinary:explain(s),wasmText:explain(t),wasmBinary:explain(u)}
    }
  }
  console.log(family,JSON.stringify(summary))
}
stats.failures = failures.length
for (const [file,value] of Object.entries({summary:stats,examples,failures}))
  writeFileSync(root+'/'+file+'.json',JSON.stringify(value,null,2)+'\n')
console.log('Wrote',root,'with',failures.length,'failed checks')
if (failures.length) process.exitCode = 1
