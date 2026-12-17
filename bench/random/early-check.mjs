// Instrument private copies. Timing runs use the unmodified packages.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {modes} from './topology-cases.mjs'
import {fixture} from './expression-cases.mjs'

const conflict=process.argv.includes('--conflict')
const study=conflict?'conflict':'early'

async function instrument(label){
  const base=label==='previous',dir=base?'projection-'+study+'/target/native':'native'
  let js=readFileSync('target/'+dir+'/index.js','utf8')
    .replaceAll('./target/wasm/','./'+dir+'/target/wasm/')
    .replace('const short=shortNodes','stats.arrangements++;const short=shortNodes')
    .replace(/function attempt\(k,extend(?:,extended=false)?(?:,turns=false)?\) \{/,'$& stats.attempts++;if(extend)stats.wide++;')
    .replace('function solve(depth,moved,limit) {','$& stats.visits++;')
    .replace('if (c.i<lo&&d.i<lo','stats.pairs++;if (c.i<lo&&d.i<lo')
  if(!base){
    js=js.replace('if (seen.size-sites.size>8) return false','if (seen.size-sites.size>8) { stats.impossible++;return false }')
      .replace('const points=conflict(moved,limit),stop=row',`$&
    if (moved) {
      const flag=crossing,n=stats.pairs,all=conflict()
      if (flag!==crossing || row!==stop || points?.length!==all?.length ||
          points?.some((v,i)=>v!==all[i])) throw Error('incident edge mismatch')
      stats.pairs=n
      stats.checked++
    }`)
  }
  if(conflict&&!base){
    // Re-run each omitted search in a separate module, so checks
    // cannot perturb counts or change the retained solver state.
    const verify=label==='replay'
    if(label==='local')js=js.replace('factor<neighbors.factor','factor!==neighbors.factor')
    js=js.replace('if (!protect && !(trial?.extend & phase)',`if (trial?.extend & phase) {
        stats.skippedNearest++
        ${verify?"if (solve(0)<0) throw Error('nearest retry succeeded')":''}
      }
      if (!protect && !(trial?.extend & phase)`)
      .replace('if (prefix && start+Math.min(k,(k+1)%loop.length)>prefix.last) continue',`if (prefix && start+Math.min(k,(k+1)%loop.length)>prefix.last) {
        stats.skippedBends++
        ${verify?`const b=loop[k]={u:p.u+t*dx,v:p.v+t*dy}
        if(projectCycles(groups,factor,originalCount,{refine:true,joint,merged,bend:{a,b,p}}))
          throw Error('bend retry succeeded')
        loop[k]=p`:''}
        continue
      }`)
      .replace('const list=neighbors[k]=[]','stats.buildPairs+=k;const list=neighbors[k]=[]')
      .replace('    return list\n  }\n  let row,crossing',`    list.grid=factor
    return list
  }
  let row,crossing`)
      .replace('let index=0,j=only',`if (list) {
          if (list.grid!==factor) stats.crossGrid++
          else if (list.used) stats.sameGrid++
          list.used=true
        }
        let index=0,j=only`)
  }
  for(const k of ['arrangements','attempts','visits','pairs'])assert(js.includes('stats.'+k+'++'))
  writeFileSync('target/'+study+'-'+label+'.mjs',js+'\nexport const stats={}\n')
  const mod=await import('../../target/'+study+'-'+label+'.mjs')
  return {engine:await mod.init(undefined,modes.all),stats:mod.stats}
}
const engines=await Promise.all((conflict?['previous','current','replay','local']:['previous','current']).map(instrument))
const stress=[]
if(conflict){
  const prior=['pilot','fresh','confirm','independent'].flatMap(k=>
    JSON.parse(readFileSync('results/early/'+k+'.json','utf8')).examples.filter(x=>x.deep))
  for(const name of ['nested','weave']){
    const ids=[...new Set(prior.filter(x=>x.name===name).map(x=>x.seed))]
    stress.push([name+'-stress',name,'tenths',ids,6],[name+'-retry',name,'offset',ids,10])
  }
}
const report={}
const hard=[68300088,68300292,68300478,68300720]
const nested=[65300000,65300002,65300004,65300006]
for(const [label,name,frame,seeds,budget] of [
  ['nested','nested','tenths',nested,3],
  ['offset','nested','offset',nested,3],
  ['sample','nested','tenths',Array.from({length:64},(_,k)=>68300000+2*k),3],
  ...[3,6,10].map(n=>['deep'+n,'nested','tenths',hard,n]),
  ['coarseRetry','weave','tenths',[65400108],2],
  ['islands','islands','fine',[65500008,65500010,65500024,65500030],3],
  ...stress,
  ['routine','six','tenths',Array.from({length:48},(_,k)=>71000000+2*k),3]
]){
  for(const {stats} of engines)Object.assign(stats,{...(conflict?{skippedNearest:0,skippedBends:0,buildPairs:0,crossGrid:0,sameGrid:0}:{}),visits:0,pairs:0,arrangements:0,attempts:0,wide:0,impossible:0,checked:0})
  let unresolved=0
  for(const seed of seeds){
    const {text,apply,scale}=fixture(name,frame,seed)
    const [a,b,replay,local]=engines.map(({engine:e})=>{
      const expr=apply(e.overlaySources(text.map(t=>e.read(t)),scale))
      const {geometry,...policy}=expr.toAdaptiveGeometry(budget)
      assert(geometry.isValid())
      return {bytes:geometry.toWKB(),...policy}
    })
    if(conflict){
      assert.deepEqual(replay,b,label+'/replay/'+seed)
      assert.deepEqual(local,b,label+'/local/'+seed)
    }
    assert.deepEqual(b,a,label+'/'+seed)
    unresolved+=Number(b.unresolved)
  }
  const [previous,current,replay,local]=engines.map(({stats})=>({...stats}))
  if(conflict){
    assert.equal(current.wide,previous.wide)
    assert.equal(local.visits,current.visits)
    assert.equal(local.crossGrid,0)
    assert.equal(replay.visits,previous.visits)
    assert.equal(replay.skippedNearest,current.skippedNearest)
    assert.equal(replay.skippedBends,current.skippedBends)
  }
  assert(current.visits<=previous.visits && current.attempts<=previous.attempts)
  assert(current.arrangements<=previous.arrangements)
  report[label]={name,frame,seeds,budget,unresolved,previous,current,local}
  const detail=conflict?
    [current.skippedNearest,'nearest searches skipped,',current.skippedBends,'bends skipped,',current.crossGrid,'cross-grid reads']:
    [current.impossible,'early exits,',previous.wide-current.wide,'wide retries avoided']
  console.log(label,previous.visits,'→',current.visits,'visits,',...detail)
}
if(conflict){
  const {previous,current,local}=report.deep6
  assert(current.visits<previous.visits && current.pairs+current.buildPairs<previous.pairs)
  assert(current.buildPairs<local.buildPairs)
  assert(current.skippedNearest>0 && current.skippedBends>0)
  assert(current.crossGrid>0 && current.sameGrid>0)
}
assert(report.nested.current.impossible>0)
if(!conflict)assert(report.deep6.previous.wide>report.deep6.current.wide)
assert(report.sample.current.checked>0)
assert.equal(report.deep10.unresolved,0)
assert.equal(report.coarseRetry.unresolved,0)
writeFileSync('target/'+study+'-checks.json',JSON.stringify(report,null,2)+'\n')
