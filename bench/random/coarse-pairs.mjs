// Exercise binary snap rounding independently of the four-source solver.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {init as previous} from '../../target/projection-coarse/index.js'
import {init} from '../../target/native/index.js'
import {fixture} from './expression-cases.mjs'
import {modes} from './topology-cases.mjs'

const engines=await Promise.all([previous,init].map(fn=>fn(undefined,modes.all)))
const trials=Number(process.env.TRIALS??1000)
const report={trials,frames:{}}
for(const frame of ['tenths','offset','fine']){
  const row=report.frames[frame]={pairs:0,errors:[0,0],invalid:[0,0],changed:0,newErrors:[],fixed:[]}
  for(let i=0;i<trials;i++){
    const seed=i?60300000+2*i:46306186
    const {text,scale}=fixture('parity',frame,seed)
    const inputs=engines.map(e=>text.slice(0,2).map(t=>e.read(t)))
    for(const op of ['symDifference','union','intersection','difference']){
      row.pairs++
      const [a,b]=engines.map((e,k)=>{
        let g
        try{g=e.robustOverlay(...inputs[k],op,scale)}
        catch(err){
          assert.match(err.message,/Robust overlay rejected/)
          row.errors[k]++
          return null
        }
        if(!g.isValid())row.invalid[k]++
        assert(g.toFloat64Array().every(x=>Math.round(x*scale)/scale===x))
        return Buffer.from(g.toWKB())
      })
      if(a && !b)row.newErrors.push({op,seed})
      if(!a && b)row.fixed.push({op,seed})
      if(a && b && !a.equals(b))row.changed++
    }
  }
  console.log(frame,row)
}
writeFileSync('target/coarse-pairs.json',JSON.stringify(report,null,2)+'\n')
for(const row of Object.values(report.frames))assert.equal(row.newErrors.length+row.invalid[1],0)
