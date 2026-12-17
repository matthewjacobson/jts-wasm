// Instrument private copies only. Cross-check the incremental scan against
// a full scan at every recursive step, including failed branches.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {seeds} from './cell-cases.mjs'
import {prepareExpression} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'

async function build(name){
  const base=name==='previous',dir=base?'projection-prune/target/native':'native'
  let code=readFileSync('target/'+dir+'/index.js','utf8')
    .replaceAll('./target/wasm/','./'+dir+'/target/wasm/')
    .replace(/function solve\(depth,[^)]*\) \{/,'$& stats.visits++;')
    .replace('if (c.i<lo&&d.i<lo','stats.pairs++; if (c.i<lo&&d.i<lo')
  assert(code.includes('stats.visits++') && code.includes('stats.pairs++'))
  if(!base){
    code=code.replace('        budget--\n        failed=bit','        stats.pruned++\n        budget--\n        failed=bit')
    assert(code.includes('stats.pruned++'))
    if(name==='free')code=code.replace('        budget--\n        failed=bit','        failed=bit')
    if(name==='incremental')code=code.replace('const last=refine','const last=false && refine')
    if(name==='current')code=code
      .replace('let row,crossing','let row,crossing\n  intersects=stillCrosses')
      .replace('const points=conflict(moved,limit),stop=row',`$&
    if (moved) {
      const flag=crossing,n=stats.pairs,all=conflict()
      if (flag!==crossing || row!==stop || points?.length!==all?.length ||
          points?.some((v,i)=>v!==all[i])) throw Error('incremental conflict mismatch')
      stats.pairs=n
      stats.checked++
    }`)
  }
  writeFileSync('target/prune-check-'+name+'.mjs',code+'\nexport const stats={}\nexport let intersects\n')
  const mod=await import('../../target/prune-check-'+name+'.mjs')
  return {engine:await mod.init(undefined,modes.all),stats:mod.stats,mod}
}
const variants=['previous','incremental','free','current']
const engines=await Promise.all(variants.map(build))
const report={}
for(const [label,frame,ids] of [
  ['first','fine',[48309228]],['second','fine',[48331226]],
  ['archived','tenths',seeds],['offset','offset',seeds],
  ['routine','fine',Array.from({length:128},(_,i)=>41000000+i*2)]
]){
  const summary=report[label]={count:ids.length,changed:[],freeChanges:[]}
  for(const {stats} of engines)Object.assign(stats,{visits:0,pairs:0,pruned:0,checked:0})
  for(const seed of ids){
    const [a,b,free,c]=engines.map(({engine})=>prepareExpression(engine,'parity',frame,seed)())
    assert(c.isValid())
    assert.deepEqual(a.toWKB(),b.toWKB())
    if(!Buffer.from(a.toWKB()).equals(free.toWKB()))summary.freeChanges.push(seed)
    if(!Buffer.from(a.toWKB()).equals(c.toWKB()))summary.changed.push(seed)
    if(ids.length===1){
      assert.equal(c.getArea(),a.getArea())
      summary.vertices=[a.getNumPoints(),c.getNumPoints()]
    }
  }
  for(const [i,{stats}] of engines.entries())summary[variants[i]]={...stats}
  const {previous,incremental,current}=summary
  assert.deepEqual(summary.changed,[],label)
  assert.equal(previous.visits,incremental.visits)
  assert(incremental.pairs<=previous.pairs)
  if(label!=='routine'){
    assert(current.pruned>0 && current.checked>0)
    assert(current.visits<previous.visits && current.pairs<incremental.pairs)
  }
  console.log(label,previous.visits,'→',current.visits,'visits,',current.pruned,'pruned')
}
// Independent parametric intersection check on all directed nonzero
// segments of a 4 by 4 grid. Include separated collinear segments.
function intersects(a,b,c,d){
  const x=b.i-a.i,y=b.j-a.j,u=d.i-c.i,v=d.j-c.j
  const dx=c.i-a.i,dy=c.j-a.j,det=x*v-y*u
  if(det){
    const t=(dx*v-dy*u)/det,s=(dx*y-dy*x)/det
    return t>=0 && t<=1 && s>=0 && s<=1
  }
  if(dx*y!==dy*x)return false
  const t=dx*x+dy*y,s=t+u*x+v*y
  return Math.min(t,s)<=x*x+y*y && Math.max(t,s)>=0
}
const grid=Array.from({length:16},(_,k)=>({i:k%4,j:k>>2}))
const segments=grid.flatMap(a=>grid.filter(b=>a!==b).map(b=>[a,b]))
const test=engines.at(-1).mod.intersects
for(const [a,b] of segments)for(const [c,d] of segments)
  assert.equal(test([a,b,c,d]),intersects(a,b,c,d))
report.segmentPairs=segments.length**2
writeFileSync('target/prune-check.json',JSON.stringify(report,null,2)+'\n')
