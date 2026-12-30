import assert from 'node:assert/strict'
import {summarize,reviewSuite} from './summary.mjs'

const modes=['old','ng']
const inputs=['standard','historical','core','replay']
const suites=[...inputs,'additional']
const overlay=/^(intersection|union|difference|symdifference|unionarea|unionlength|overlayareatest)$/i
const round=x=>Math.round(x*100)/100
const status=t=>t.skip?'skip':t.wasm==='pass'&&t.expected===false?'no expectation':
  ['pass','error'].includes(t.wasm)?t.wasm:'fail'

export function transitions(before,after){
  assert.equal(before.length,after.length)
  const changed=[]
  for(const [i,t] of before.entries()){
    const u=after[i]
    for(const key of ['id','op','expected','skip','platform'])assert.deepEqual(t[key],u[key],'Inventory drift '+t.id)
    const from=status(t),to=status(u)
    if(from!==to)changed.push({id:t.id,op:t.op,from,to})
  }
  return changed
}

function counts(summary){
  const {standard,historical,core,additional,replay}=summary
  const xml=s=>({total:s.total,jvmPassed:s.jvmPassed,wasmPassed:s.wasmPassed,
    unmet:s.unmet,exceptions:s.exceptions,noExpectation:s.noExpectation,parity:s.parity})
  const junit=s=>({total:s.total,jvmPassed:s.jvmPassed,executed:s.executed,wasmPassed:s.wasmPassed,
    skipped:s.skipped.length,failures:s.failures.map(t=>t.id),jvmFailures:s.jvmFailures})
  return {standard:xml(standard),historical:xml(historical),core:junit(core),additional:junit(additional),
    replay:{total:replay.total,wasmPassed:replay.wasmPassed,failures:replay.failures.map(t=>t.id)}}
}

export function median(list){
  const a=list.toSorted((a,b)=>a-b)
  assert(a.length&&a.every(n=>Number.isFinite(n)&&n>=0),'Missing or invalid timing')
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2
}

function times(rows){
  const entries=Object.entries(rows)
  return Object.fromEntries(['jvm','wasm'].map(engine=>{
    const sum=items=>items.reduce((total,t)=>{
      const n=t[engine+'Ms']
      assert(Number.isFinite(n)&&n>=0,'Missing '+engine+' timing for '+t.id)
      return total+n
    },0)
    return [engine,sum(entries.flatMap(([suite,items])=>engine==='jvm'?
      (suite==='replay'?[]:items):items.filter(t=>!t.skip)))]
  }))
}

export function overlayReport(read,pkg,tests,baseline){
  const run=read('run')
  const {version,rounds,samples,slow}=run
  assert.equal(version,pkg.version)
  assert.equal(run.sha256,pkg.sha256)
  assert.equal(run.jar,pkg.jar)
  assert.equal(run.tests,tests)
  assert(Number.isSafeInteger(rounds)&&rounds>0)
  assert.equal(samples.length,2*rounds)
  for(const [trial,rows] of Object.entries(slow)){
    assert(modes.includes(trial)&&rows.some(t=>t.id.endsWith('TestOverlay-geos-997-union-slow.xml#1.1')))
    for(const t of rows){
      assert(t.expected&&t.jvm==='pass'&&t.wasm==='pass'&&t.parity==='exact','Review slow fixture')
      assert(Number.isFinite(t.jvmMs)&&Number.isFinite(t.wasmMs),'Missing slow timing')
    }
  }
  const first={},summary={},divergences=[],timing={},changes=[],totals={}
  const shared=new Set()
  for(const key of ['standard','historical']){
    const passed=trial=>read(trial+'-0-'+key).rows.filter(t=>overlay.test(t.op)&&t.expected
      &&t.jvm==='pass'&&t.wasm==='pass').map(t=>t.id)
    const control=new Set(passed('old'))
    for(const id of passed('ng'))if(control.has(id))shared.add(id)
  }
  for(const trial of modes){
    totals[trial]=[]
    for(let i=0;i<rounds;i++){
      assert(samples.some(s=>s.trial===trial&&s.i===i),'Incomplete pair')
      const data=Object.fromEntries(inputs.map(key=>{
        const suite=read(trial+'-'+i+'-'+key)
        assert.equal(suite.trial,trial)
        return [key,suite]
      }))
      const result=summarize(pkg,tests,data)
      if(!i){
        summary[trial]=result
        first[trial]=data
        for(const key of ['standard','historical']){
          assert(!result[key].unscored.length)
          for(const {id,parity,jvm,wasm,detail} of result[key].differences){
            const bothThrew=wasm==='error'&&!['pass','fail'].includes(jvm)
            divergences.push({trial,key,id,parity,jvm,wasm,detail,bothThrew})
          }
        }
        for(const t of data.core.rows)if(!t.skip&&(t.jvm==='pass')!==(t.wasm==='pass'))
          divergences.push({trial,key:'core',id:t.id,jvm:t.jvm,wasm:t.wasm})
        for(const t of result.replay.failures)divergences.push({trial,key:'replay',id:t.id})
      }
      for(const key of suites){
        assert.equal(result[key].outcomeSHA256,summary[trial][key].outcomeSHA256,'Unstable '+trial+' '+key+' results')
      }
      const {standard,historical,core,replay}=data
      const xml=[...standard.rows,...historical.rows]
      const direct=xml.filter(t=>overlay.test(t.op))
      totals[trial].push({
        regular:times({xml,core:core.rows,replay:replay.rows}),
        standard:times({standard:standard.rows}),historical:times({historical:historical.rows}),
        overlayXML:times({direct}),sharedOverlayXML:times({direct:direct.filter(t=>shared.has(t.id))}),
        junit:times({core:core.rows}),replay:times({replay:replay.rows}),
        africa:times({core:core.rows.filter(t=>t.id.endsWith('CascadedPolygonUnionFileTest#testAfrica2'))})
      })
    }
  }
  for(const key of inputs){
    for(const row of transitions(first.old[key].rows,first.ng[key].rows))changes.push({suite:key,...row})
  }
  for(const key of Object.keys(totals.old[0])){
    timing[key]={}
    for(const engine of key==='replay'?['wasm']:['jvm','wasm']){
      const values=trial=>totals[trial].map(t=>t[key][engine])
      const old=median(values('old')),ng=median(values('ng'))
      timing[key][engine]={oldMs:round(old),ngMs:round(ng),changePct:old?round((ng/old-1)*100):null,
        oldRunsMs:values('old').map(round),ngRunsMs:values('ng').map(round)}
    }
  }
  const transitionsByType=Object.groupBy(changes,t=>t.from+' -> '+t.to)
  return {version,sha256:pkg.sha256,jar:pkg.jar,tests,rounds,old:counts(summary.old),ng:counts(summary.ng),
    transitions:Object.fromEntries(Object.entries(transitionsByType).map(([k,v])=>[k,v.length])),
    controlIssues:reviewSuite(summary.old,baseline,true),divergences,sharedOverlayCount:shared.size,
    timing,slow,geometryDifferences:run.geometryDifferences,changes}
}
