import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {discover,execute} from './core-runner.mjs'
import {setupPlatform,gmlChecks} from './platform.mjs'
import {runXml} from './xml-runner.mjs'
import {replay} from './replay.mjs'
import {release} from '../../tools/upstream-release.mjs'
import {summarize,xmlSummary} from './summary.mjs'
import {transitions} from './overlay-report.mjs'

export function inspect(root,xml){
  const ids=['standard','historical'].flatMap(key=>{
    const rows=trial=>JSON.parse(readFileSync(root+'/'+trial+'-0-'+key+'.json')).rows
    return transitions(rows('old'),rows('ng')).filter(t=>t.from==='pass'&&t.to==='fail').map(t=>t.id)
  })
  if(!ids.length)return []
  const output=execFileSync('java',['-Djts.overlay=ng','-cp',xml.cp,'bench/upstream/OverlayDifferences.java',
    xml.tests+'/test/resources/testxml',...ids],{encoding:'utf8'})
  return output.trim().split(/\r?\n/).filter(Boolean).map(line=>{
    const [id,expectedType,actualType,...numbers]=line.split('\t')
    const [expectedPoints,actualPoints,expectedValid,actualValid,equalAfterUnion,areaDelta,lengthDelta,discreteHausdorff]=numbers.map(n=>JSON.parse(n))
    return {id,expectedType,actualType,expectedPoints,actualPoints,expectedValid,actualValid,equalAfterUnion,areaDelta,lengthDelta,discreteHausdorff}
  })
}

// Fail closed if the installed API did not actually change Geometry dispatch.
// The rings are equal after normalization but have different starting vertices.
function verifyMode(jts,trial){
  const reader=new jts.io.WKTReader()
  const a=reader.read('POLYGON ((0 0, 0 4, 4 4, 4 0, 0 0))')
  const b=reader.read('POLYGON ((2 2, 2 6, 6 6, 6 2, 2 2))')
  const expected=jts.operation.overlayng.OverlayNGRobust.overlay(a,b,1)
  assert.equal(a.intersection(b).equalsExact(expected),trial==='ng','Check Geometry overlay dispatch')
}

export async function measure(options,{cases,output,xml},{rounds,slow}){
  const {root,init,version,report}=options
  const tests=release(version).tests
  const gml=gmlChecks(cases)
  const run={version,tests,sha256:report.sha256,jar:report.jar,rounds,slow:{},samples:[]}
  const save=(name,data)=>writeFileSync(root+'/'+name+'.json',JSON.stringify(data)+'\n')
  for(let i=0;i<rounds;i++){
    for(const trial of i%2?['ng','old']:['old','ng']){
      console.log(version,trial,'round',i+1)
      const {jts}=trial==='ng'?await init({overlay:'ng'}):await init()
      verifyMode(jts,trial)
      const data={}
      function record(name,rows,files){
        data[name]={version,sha256:report.sha256,tests,trial,files,rows}
        save(trial+'-'+i+'-'+name,data[name])
      }
      const inventory=[]
      for(const name of ['standard','historical']){
        const {files,results,all}=runXml({...xml,root,jts,name,trial})
        record(name,results,files)
        inventory.push(...files)
        if(name==='historical')assert.deepEqual(inventory.sort(),all.filter(p=>!p.endsWith('-slow.xml')))
      }
      const fresh=discover({...options,extended:true,trial})
      assert.deepEqual(fresh.map(t=>t.id),cases.map(t=>t.id),'JUnit inventory drift')
      const current=cases.map((t,k)=>({...t,jvm:fresh[k].jvm,jvmMs:fresh[k].jvmMs}))
      let probe
      const rows=await execute(current,output,p=>{
        probe=p
        return setupPlatform(p,root,options.core)
      },trial)
      record('core',rows)
      probe.selectOverlay(trial==='ng')
      record('replay',[...replay(options,jts,rows,true),...gml.run(probe,jts,true)])
      const summary=summarize(report,tests,data)
      save(trial+'-'+i+'-summary',summary)
      run.samples.push({trial,i})
      console.log(version,trial,'standard',summary.standard.wasmPassed,'historical',summary.historical.wasmPassed,
        'JUnit',summary.core.wasmPassed,'additional',summary.additional.wasmPassed,'replay',summary.replay.wasmPassed)
    }
  }
  for(const trial of slow==='both'?['ng','old']:slow==='ng'?['ng']:[]){
    const {files,results}=runXml({...xml,root,name:'slow',trial,timeout:trial==='ng'?90000:3600000})
    save(trial+'-slow',results)
    const summary=xmlSummary({files,rows:results})
    assert(results.some(t=>t.id.endsWith('TestOverlay-geos-997-union-slow.xml#1.1')))
    assert(summary.wasmPassed===summary.total&&summary.jvmPassed===summary.total&&summary.parity.exact===summary.total,'Review slow fixture')
    run.slow[trial]=results
  }
  run.geometryDifferences=inspect(root,xml)
  save('run',run)
  return run
}
