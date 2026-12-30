import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewSuite,summarize,xmlSummary} from './summary.mjs'
import {checkOverlay} from './slow-summary.mjs'
import {executeXml,runXml} from './xml-runner.mjs'

const pass={id:'simple',expected:true,jvm:'pass',wasm:'pass',parity:'exact'}
const slowId='robust/overlay/TestOverlay-geos-997-union-slow.xml#1.1'
test('slow OverlayNG requires the full fixture, both successful engines and matching measurements',()=>{
  const trace={ms:3,areas:[10,8,16,2,8,6,14],points:[5,5,9,5,7,7,14]}
  const row={...pass,id:slowId,op:'overlayAreaTest',jvmOverlay:trace,wasmOverlay:trace}
  const passes=extra=>checkOverlay([{...row,...extra}])[0].passed
  assert(passes({}))
  assert.throws(()=>checkOverlay([]),/Missing GEOS/)
  assert.throws(()=>runXml({name:'standard',overlay:'ng'}),/slow suite/)
  assert.throws(()=>passes({wasmOverlay:{...trace,areas:[NaN]}}))
  for(const bad of [{expected:false},{jvm:'timeout'},{wasm:'error'},{parity:'unscored'},{wasmOverlay:undefined},
    {wasmOverlay:{...trace,points:[5,5,9,5,7,7,13]}},
    {wasmOverlay:{...trace,areas:trace.areas.map(a=>2*a)}},
    {jvmOverlay:{...trace,areas:trace.areas.map(()=>1)},wasmOverlay:{...trace,areas:trace.areas.map(()=>1)}}])
    assert(!passes(bad))
})

test('OverlayNG uses the right order for both differences and leaves default dispatch alone',()=>{
  const calls=[]
  class Geometry {
    constructor(area){this.area=area}
    getArea(){return this.area}
    getNumPoints(){return 5}
    union(){return new Geometry(16)}
    intersection(){return new Geometry(2)}
    difference(){return new Geometry(this.area-2)}
    symDifference(){return new Geometry(14)}
  }
  const jts={
    geom:{Geometry,GeometryFactory:class {}},
    io:{WKTReader:class {read(s){return new Geometry(+s)}}},
    operation:{overlayng:{OverlayNGRobust:{overlay(a,b,code){
      calls.push([a.area,b.area,code])
      return new Geometry([0,2,16,a.area-2,14][code])
    }}}}
  }
  const records=['case\t\tfalse\tMTA=\tOA==','op\t'+slowId+'\t4\ttrue\toverlayAreaTest\tA\tB']
  assert.deepEqual(executeXml(records,jts).outputs,[slowId+'\tBtrue'])
  assert.deepEqual(calls,[])
  const {outputs,entries}=executeXml(records,jts,'ng')
  assert.deepEqual(outputs,[slowId+'\tBtrue'])
  assert.deepEqual(calls,[[10,8,2],[10,8,1],[10,8,3],[8,10,3],[10,8,4]])
  assert.deepEqual(entries[0][1].wasmOverlay.areas,[10,8,16,2,8,6,14])
})
const xml=rows=>xmlSummary({rows,files:['sample.xml']})
test('expectations, error messages and timeouts have distinct outcomes',()=>{
  const result=xml([pass,{...pass,id:'b',expected:false},
    {id:'c',jvm:'exception',wasm:'error',parity:'same error message'},
    {id:'d',jvm:'timeout',wasm:'timeout',parity:'unscored'}])
  assert.equal(result.wasmPassed,1)
  assert.equal(result.noExpectation,1)
  assert.equal(result.exceptions,1)
  assert.equal(result.differences.length,0)
  assert.equal(result.unscored.length,1)
})
test('duplicate IDs and equal pass counts with different results cannot pass parity',()=>{
  assert.throws(()=>xml([pass,pass]),/Duplicate/)
  assert.equal(xml([{...pass,parity:'different'}]).differences.length,1)
})
const report={version:'1.0.0',sha256:'archive',jar:'binary'}
const suite=rows=>({...report,tests:'tests',files:['a'],rows})
const data={standard:suite([pass]),historical:suite([pass]),replay:suite([pass]),
  core:suite([{id:'ATest#x',jvm:'pass',wasm:'assertion'},{id:'BTest#x',jvm:'pass',skip:'AWT'},{id:'CTestOne#y',jvm:'pass',wasm:'pass'}])}
test('mixing packages or test releases is rejected',()=>{
  assert.throws(()=>summarize({...report,sha256:'second'},'tests',data),/Wrong package/)
  assert.throws(()=>summarize(report,'other',data),/Wrong package/)
})
test('a reviewed failure remains visible, strict mode fails, and a new skip requires review',()=>{
  const baseline=summarize(report,'tests',data)
  assert.deepEqual(reviewSuite(baseline,baseline,false),[])
  assert(reviewSuite(baseline,baseline,true).length)
  const changed=structuredClone(data)
  changed.core.rows[1].skip='unsupported'
  assert(reviewSuite(summarize(report,'tests',changed),baseline,false).length)
})

test('strict CI allows shared issue reproductions and rejects a reviewed Wasm-only regression',()=>{
  const current=structuredClone(data)
  current.core.rows[0].wasm='pass'
  const issue=current.core.rows[2]
  issue.jvm=issue.wasm='assertion'
  function check(){
    const summary=summarize(report,'tests',current)
    return reviewSuite(summary,summary,true)
  }
  assert.deepEqual(check(),[])
  issue.jvm='pass'
  assert(check().length)
  issue.wasm='pass'
  current.replay.rows[0].wasm='fail'
  assert(check().length)
})

test('platform checks count original tests separately from installed writer replays',()=>{
  const expanded=structuredClone(data)
  const id='org.locationtech.jts.io.gml2.StaticPointTest#testSinglePointRoundTrip'
  const test={id,jvm:'pass',wasm:'pass',platform:'XML parser'}
  expanded.core.rows.push(test)
  assert.throws(()=>summarize(report,'tests',expanded),/Missing GML/)
  expanded.replay.rows.push({id,op:'GMLWriter',wasm:'pass'})
  const baseline=summarize(report,'tests',expanded)
  assert.equal(baseline.core.platform.passed,1)
  assert.equal(baseline.replay.operations.GMLWriter,1)
  test.wasm='assertion'
  assert(reviewSuite(summarize(report,'tests',expanded),baseline,false).includes('platform-assisted JUnit failure'))
  test.skip='XML parser'
  assert.throws(()=>summarize(report,'tests',expanded),/Unexecuted/)
})

test('blocked XML replays remain visible and cannot pass even after a baseline refresh',()=>{
  const blocked=structuredClone(data)
  const id='org.locationtech.jts.io.gml2.StaticPointTest#testSinglePointRoundTrip'
  blocked.core.rows.push({id,jvm:'pass',skip:'XML test platform unavailable'})
  blocked.replay.rows.push({id,op:'GMLWriter',wasm:'blocked'})
  const stats=summarize(report,'tests',blocked)
  assert.equal(stats.replay.blocked.length,1)
  assert.equal(stats.replay.wasmPassed,1)
  assert.equal(stats.replay.total,2)
  assert(reviewSuite(stats,stats,false).includes('blocked package replay requires review'))
})

test('the snapshot fallback rejects unrelated and mixed compilation errors',async()=>{
  const {xmlBlockers}=await import('./snapshot-diagnostics.mjs')
  const error='[ERROR] Method javax.xml.stream.XMLInputFactory.setProperty()V was not found\n'
  const trace='    at org.locationtech.jts.io.kml.KMLReader.<init>(KMLReader.java:111)\n'
  assert.equal(xmlBlockers(error+trace+error+trace).length,1)
  assert.deepEqual(xmlBlockers(error),[])
  assert.deepEqual(xmlBlockers(error+trace+'[ERROR] Compilation failure\n'),[])
  assert.deepEqual(xmlBlockers(error+trace+error.replace('javax.xml','org.locationtech.jts')+trace),[])
})

test('Linux x64 accepts only the reviewed complete alternate standard XML outcome',()=>{
  const current=structuredClone(data)
  current.core.rows[0].wasm='pass'
  const run=()=>summarize(report,'tests',current)
  const baseline=run()
  current.standard.rows[0]={...pass,parity:'tolerance'}
  baseline.standard.linuxX64OutcomeSHA256=run().standard.outcomeSHA256
  const check=host=>reviewSuite(run(),baseline,true,host)
  assert.deepEqual(check('linux-x64'),[])
  assert.deepEqual(check('darwin-arm64'),['standard outcomeSHA256 requires review'])
  current.historical.rows[0]={...pass,parity:'tolerance'}
  assert.deepEqual(check('linux-x64'),['historical outcomeSHA256 requires review'])
  current.standard.rows[0].parity='different'
  assert(check('linux-x64').includes('standard outcomeSHA256 requires review'))
  assert(check('linux-x64').includes('standard XML diverged from JVM'))
})
