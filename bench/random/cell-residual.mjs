import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {polygons} from './topology-checks.mjs'
const data={}
for(const [label,path] of [['before','projection-cell/target/native'],['after','projection-fine/target/native'],['withoutCorrection','projection-fine/target/native']]){
 let src=readFileSync('target/'+path+'/index.js','utf8').replaceAll('./target/wasm/','./'+path+'/target/wasm/')
 if(label==='withoutCorrection')src=src.replace('function balanceArea() {','function balanceArea() {return;')
 writeFileSync('target/cell-'+label+'.mjs',src)
 const e=await (await import('../../target/cell-'+label+'.mjs')).init(undefined,modes.all)
 for(const seed of [48309228,48331226]){
  const {shapes,apply,text,selected,scale,origin,lattice}=fixture('parity','fine',seed)
  const ref=boundary(shapes,[0],selected)
  const g=apply(e.overlaySources(text.map(t=>e.read(t)),scale)).toGeometry()
  const local=polygons(g).map(p=>p.map(r=>r.map(v=>(Math.round(v*scale)-origin)/lattice)))
  const c=compareBoundary(ref,local,0,lattice)
  const out=(data[seed]??={})[label]={...c,wkb:Buffer.from(g.toWKB()).toString('hex')}
  console.log(label,seed,c.missing.count,c.extra.count,data[seed].before.wkb===out.wkb)
 }
}
writeFileSync('target/cell-residuals.json',JSON.stringify(data,null,2)+'\n')
