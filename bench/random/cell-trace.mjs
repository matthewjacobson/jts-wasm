// Keep instrumentation out of the two timed builds.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {seeds} from './cell-cases.mjs'
import {modes} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
const trace={}
for(const [name,path] of [['before','projection-cell/target/native'],['after','native']]){
  const src=readFileSync('target/'+path+'/index.js','utf8')
    .replaceAll('./target/wasm/','./'+path+'/target/wasm/')
    .replace(/function solve\(depth,[^)]*\) \{/,'$& visits++;')
  assert(src.includes('visits++'))
  writeFileSync('target/cell-trace-'+name+'.mjs',src+'\nexport let visits; export function reset(){visits=0}\n')
  const mod=await import('../../target/cell-trace-'+name+'.mjs')
  const e=await mod.init(undefined,modes.all),overlay=e.robustOverlay
  let calls
  e.robustOverlay=(...args)=>{calls++;return overlay(...args)}
  for(const seed of seeds)for(const frame of ['tenths','offset']){
    const {shapes,apply,text,selected,scale}=fixture('parity',frame,seed)
    const expected=reference(shapes,selected)
    const inputs=text.map(t=>e.read(t))
    mod.reset()
    calls=0
    const g=apply(e.overlaySources(inputs,scale)).toGeometry()
    assert(g.isValid())
    const error=Math.abs(g.getArea()*scale**2-expected.area)
    const row=trace[seed]??={}
    const pair=row[frame]??={}
    pair[name]={visits:mod.visits,calls,error}
  }
}
const pairs=Object.values(trace).flatMap(Object.values)
const total={}
for(const name of ['before','after']){
  const x=pairs.map(pair=>pair[name])
  total[name]={visits:x.reduce((s,c)=>s+c.visits,0),maxVisits:Math.max(...x.map(c=>c.visits)),
    fallbacks:x.filter(c=>c.calls).length,meanAreaError:x.reduce((s,c)=>s+c.error,0)/x.length}
}
total.better=pairs.filter(r=>r.before.error>r.after.error).length
total.worse=pairs.filter(r=>r.before.error<r.after.error).length
console.log(total)
writeFileSync('target/cell-trace.json',JSON.stringify({total,trace},null,2)+'\n')
