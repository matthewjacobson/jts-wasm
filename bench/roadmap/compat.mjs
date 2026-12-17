import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { delimiter } from 'node:path'
import assert from 'node:assert/strict'
import { jar,version } from '../../tools/bindings.mjs'
import { init } from '../../target/native/index.js'
import { valueArgument,components,collectionComponents } from './values.mjs'
import { valueProbes } from './value-probes.mjs'
import { topologyProbes } from './topology-probes.mjs'
import { stateProbes } from './state-probes.mjs'
import { probes } from './probes.mjs'

const json=path=>JSON.parse(readFileSync(path))
const dir='target/compat'
mkdirSync(dir,{recursive:true})
const rows=json('target/native/inventory.json').filter(m=>m.path)
const catalog=new Map(rows.map(m=>[m.path,m]))
assert.equal(catalog.size,rows.length)
const e=await init(),{jts,read}=e, factory=new jts.geom.GeometryFactory()
const pathFn=p=>p.split('.').reduce((o,k)=>o[k],jts)
for(const m of rows) assert.equal(typeof pathFn(m.path),'function',m.path)
function convert(t,v) {
  switch(t) {
    case 'geom.GeometryFactory':return factory
    case 'geom.PrecisionModel':return new jts.geom.PrecisionModel(Number(v))
    case 'geom.LineSegment':return new jts.geom.LineSegment(...read(v).getCoordinates())
    case 'geom.Coordinate':return read(v).getCoordinate()
    case 'geom.Coordinate[]':return read(v).getCoordinates()
    case 'geom.Geometry[]':return v.split('|').map(read)
    case 'geom.CoordinateSequence':return read(v).getCoordinateSequence()
    case 'geom.Envelope':return read(v).getEnvelopeInternal()
    case 'java.lang.Object':return jts.values.boxInt(v)
    default:return valueArgument(e,factory,t,v)
  }
}
function encode(value,t) {
  if(value==null) return 'null'
  if(t==='java.util.List') return '['+jts.values.toObjects(value).map(jts.values.asInt).sort().join(', ')+']'
  if(Array.isArray(value))return value.map(v=>encode(v,t.slice(0,-2))).join('|')
  if(t==='geom.Coordinate')return [value.getX(),value.getY(),value.getZ(),value.getM()].join(',')
  if(value instanceof jts.geom.Geometry)return value.getGeometryType()+':'+Buffer.from(value.toWKB()).toString('base64')
  const fields=components(t,value)
  if(fields)return '@'+fields.join(',')
  return String(value)
}
function run(plan) {
  let receiver,value
  try {
    for(const {path,args} of plan){
      const m=catalog.get(path),fn=pathFn(path)
      const inputs=m.params.map((t,i)=>convert(t,args[i]))
      if(m.kind==='new') value=receiver=fn(...inputs)
      else value=m.kind==='static'?fn(...inputs):fn(receiver,...inputs)
    }
    const last=catalog.get(plan.at(-1).path)
    if(value && last.owner.startsWith('noding.') && ['java.util.List','java.util.Collection'].includes(last.result))
      return '@'+collectionComponents(jts,value).join(',')
    return last.result==='void'?encode(receiver,last.owner):encode(value,last.result)
  } catch(err) {return '!'+String(err.message??err).replace(/\s+/g,' ')}
}

execFileSync('javac',['-cp',jar,'-d',dir,'bench/Oracle.java','bench/GeneratedOracle.java','bench/roadmap/ValueOracle.java','bench/roadmap/Compat.java'])
function check(plans,actual=plans.map(run)){
  const lines=plans.map((plan,i)=>{
    const eps=/buffer|Overlay|triangulate/.test(plan.at(-1).path)?1e-8:1e-10
    return [actual[i],eps,...plan.flatMap(({path,args})=>{
      const m=catalog.get(path)
      return [m.owner,m.name,m.params.join(','),...args]
    })].join('\t')
  })
  const output=execFileSync('java',['-cp',dir+delimiter+jar,'Compat'],{
    encoding:'utf8',input:lines.join('\n')+'\n',maxBuffer:16*1024*1024,timeout:90000})
  const verdicts=output.trimEnd().split(/\r?\n/)
  assert.equal(verdicts.length,plans.length)
  return verdicts.map((v,i)=>{
    const shared=v.startsWith('JVM_ERROR ')&&actual[i].startsWith('!')&&
      v.split(' ').slice(2).join(' ').trim()===actual[i].slice(1).trim()
    return {status:v==='PASS'?'pass':v.startsWith('EQUAL_RADIUS')?'tie':shared?'sharedError':v.startsWith('JVM_ERROR')?'jvmError':actual[i].startsWith('!')?'wasmError':'difference',
      verdict:v,actual:actual[i].slice(0,200)}
  })
}
const seeds=Array.from({length:16},(_,i)=>39101+i)
const generated=seeds.flatMap(seed=>[...probes(rows,seed)])
generated.push(...valueProbes(rows),...stateProbes(rows),...topologyProbes(rows))
// Keep the smallest witnesses from earlier runs independent of the generator.
const regressions=json('bench/roadmap/regressions.json')
for(const r of regressions) generated.push(r.plan)
const plans=[...new Map(generated.map(p=>[JSON.stringify(p),p])).values()]
const outcomes=check(plans)
const counts=Object.fromEntries(Object.entries(Object.groupBy(outcomes,r=>r.status)).map(([k,rows])=>[k,rows.length]))
const seen=new Set(),passed=new Set(),observed=new Set(),failures=new Map()
for(const [i,out] of outcomes.entries()) {
  const plan=plans[i]
  for(const step of plan){
    seen.add(step.path)
    if(out.status==='pass')passed.add(step.path)
  }
  const path=plan.at(-1).path
  if(out.status==='pass')observed.add(path)
  if(out.status!=='pass'&&!failures.has(path)) failures.set(path,{...out,plan})
}
console.log(counts,passed.size,'paths')
for(const [path,out] of failures)console.log(path,out.status,out.verdict.slice(0,95),out.actual.slice(0,65))
writeFileSync(dir+'/probe.json',JSON.stringify({counts,failures:[...failures.values()]},null,2))

// Delta debugging for flat WKT arguments. Re-run both engines for every
// candidate. Never shrink a numerical disagreement to an invalid-input error.
function* reductions(plan) {
  for(const [i,step] of plan.entries()) for(const [j,arg] of step.args.entries()) {
    if(typeof arg!=='string') continue
    const match=/^(POLYGON|LINEARRING|LINESTRING) \(\(?([^()]+)\)\)?$/.exec(arg)
    if(!match)continue
    const [,type,text]=match,points=text.split(','),closed=type!=='LINESTRING'
    if(closed)points.pop()
    if(points.length<=(closed?3:2))continue
    for(let k=0;k<points.length;k++){
      const shorter=points.toSpliced(k,1)
      if(closed)shorter.push(shorter[0])
      const wkt=arg.replace(text,shorter.join(','))
      try {if(!read(wkt).isValid())continue} catch{continue}
      const candidate=structuredClone(plan)
      candidate[i].args[j]=wkt
      yield candidate
    }
  }
}
function minimize(plan,status) {
  for(let round=0;round<32;round++){
    const choices=Array.from(reductions(plan)).slice(0,64)
    if(!choices.length)break
    const i=check(choices).findIndex(r=>r.status===status)
    if(i<0)break
    plan=choices[i]
  }
  return {plan,...check([plan])[0]}
}
const fixtures=[]
for(const [path,{plan,status}] of failures) {
  const reduced=minimize(plan,status)
  assert.equal(reduced.status,status)
  fixtures.push({path,original:plan,...reduced})
}
writeFileSync(dir+'/fixtures.json',JSON.stringify(fixtures,null,2)+'\n')
// Verify that the oracle catches a deliberately changed scalar.
const negative=[[{path:'operation.distance.DistanceOp.distance2',args:['POINT (0 0)','POINT (3 4)']}]]
assert.equal(check(negative,['0'])[0].status,'difference')
assert.equal(check(negative)[0].status,'pass')
// Perturb only one aspect of a known-good value to test the checker.
const controls=[
  ['noding.snapround.SnapRoundingNoder.getNodedSubstrings',s=>s.replace(/^@\d+,/,'@999,')],
  ['geomgraph.GeometryGraph.computeEdgeIntersections',s=>s.replace(/^@1,/,'@0,')],
  ['geom.LineSegment.reverse',s=>'@'+s.slice(1).split(',').reverse().join(',')],
  ['geom.util.AffineTransformation.newInstance1_doubleArray',s=>s.replace('@1,','@NaN,')],
  ['geom.impl.PackedCoordinateSequence$Double.setOrdinate',s=>s.replace('@3,3,0,','@3,3,1,')],
  ['triangulate.quadedge.Vertex.setZ',s=>s.replace(/,[^,]+$/,',123')]
]
const witnesses=controls.map(([path])=>plans.find(p=>p.at(-1).path===path))
const perturbed=witnesses.map((p,i)=>{
  const actual=run(p),bad=controls[i][1](actual)
  assert.notEqual(actual,bad,controls[i][0])
  return bad
})
assert(check(witnesses,perturbed).every(r=>r.status==='difference'))
const existing=new Set()
for(const name of ['comparisons','instances','constructors']) {
  const file=json('target/native/'+name+'.json')
  assert.equal(file.exports,rows.length)
  assert.equal(file.failures.length,0)
  for(const path of file.paths){
    assert(catalog.has(path))
    if(!file.expectedExceptions?.some(f=>f.path===path)) existing.add(path)
  }
}
const signatures=rows.map(m=>({path:m.path,owner:m.owner,kind:m.kind,signature:m.name+'('+m.params.join(',')+')',
  original:existing.has(m.path),probe:seen.has(m.path),probeFinalMatch:observed.has(m.path),matched:existing.has(m.path)||passed.has(m.path),
  discrepancy:failures.get(m.path)?.status??null}))
const summarize=list=>({available:list.length,matched:list.filter(m=>m.matched).length,
  untested:list.filter(m=>!m.original&&!m.probe).length,discrepancies:list.filter(m=>m.discrepancy).length})
const groups=fn=>Object.fromEntries(Object.entries(Object.groupBy(signatures,fn)).map(([k,v])=>[k,summarize(v)]))
const classes=groups(m=>m.owner),packages=groups(m=>m.owner.split('.').slice(0,-1).join('.'))
const report={jts:version,node:process.version,seeds,counts,generated:generated.length,distinctPlans:plans.length,existing:existing.size,probed:seen.size,
  setupOnly:signatures.filter(m=>m.matched&&!m.original&&!m.probeFinalMatch).length,
  owners:Object.keys(classes).length,ownersMatched:Object.values(classes).filter(c=>c.matched).length,
  ...summarize(signatures),packages,classes,signatures}
console.log(summarize(signatures),report.ownersMatched,'owners with a match')
writeFileSync(dir+'/scorecard.json',JSON.stringify(report,null,2)+'\n')
const table=Object.entries(packages).sort(([a],[b])=>a.localeCompare(b,'en')).map(([pkg,c])=>
  '| '+pkg+' | '+c.matched+' | '+c.available+' | '+(100*c.matched/c.available).toFixed(1)+'% | '+c.discrepancies+' |').join('\n')
writeFileSync(dir+'/scorecard.md',[
  '# JVM compatibility by JTS package','',
  report.matched+' of '+report.available+' signatures and '+report.ownersMatched+' of '+report.owners+' owners had at least one matching outcome.',
  report.setupOnly+' signatures matched only as setup calls followed by a successful observation. The JSON records final observations in probeFinalMatch and earlier comparisons in original. A match need not cover every input or error path.',
  'A signature can have both a match and an alternate result. The JSON file records these separately.','',
  '| JTS package | Matched | Exposed | Coverage | With differences |','|---|---:|---:|---:|---:|',table,'',
  '[Per-class and per-signature results](scorecard.json) · [Minimized examples](fixtures.json)',''
].join('\n'))
assert.equal(counts.pass+(counts.tie??0),plans.length)
assert(report.matched>=1545)
const baseline=json('results/diagnostics/scorecard.json')
const matches=new Set(signatures.filter(m=>m.matched).map(m=>m.path))
for(const m of baseline.signatures)if(m.matched)assert(matches.has(m.path),'Lost coverage for '+m.path)
assert((counts.tie??0)<=4)
for(const f of fixtures)assert(regressions.some(r=>r.path===f.path&&r.status===f.status),'Review new difference '+f.path)
