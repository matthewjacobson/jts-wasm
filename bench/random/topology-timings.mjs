import {chain,families,operations,prepare,rounds,sample} from './topology-cases.mjs'
import {oracle} from './topology-checks.mjs'

// Time a complete sequence, including one area measurement per output.
// Parsing, the independent oracle and validity checks stay outside the timer.
function workload(engine,fixtures,adaptive) {
  const pairs=fixtures.map(f=>prepare(engine,f,adaptive))
  return validate=>{
    let sum=0
    for(const [i,pair] of pairs.entries()) {
      const {a,b,overlay}=pair
      const test=validate&&oracle(fixtures[i])
      function visit(op,g) {
        sum+=g.getArea()
        if(validate && (!g.isValid()||!test(g,op).coverage))
          throw Error('Failed preflight '+fixtures[i].family+'/'+fixtures[i].seed+' '+op)
      }
      const intersection=overlay(a,b,1)
      visit('intersection',intersection)
      for(let j=1;j<operations.length;j++) visit(operations[j],overlay(a,b,j+1))
      chain(pair,intersection,visit)
    }
    return sum
  }
}

export function measure(engines) {
  const timings={}
  for(const family of Object.keys(families)) {
    if(family==='largeCombs') continue // stock loses all polygons
    const seeds=[527101,527103,527108,527112]
    const fixtures=seeds.map(s=>sample(family,s))
    const runs=engines.map((e,i)=>workload(e,fixtures,i===2))
    const sums=runs.map(fn=>fn(true)),samples=runs.map(()=>[])
    for(let r=0;r<20;r++) {
      for(let k=0;k<runs.length;k++) {
        const j=(r+k)%runs.length
        const start=performance.now(),sum=runs[j](false)
        const ms=(performance.now()-start)/fixtures.length
        if(sum!==sums[j] || !Number.isFinite(sum) || sum<=0) throw Error('Unstable '+family)
        if(r>=5) samples[j].push(ms)
      }
    }
    const medianMs=samples.map(s=>s.toSorted((a,b)=>a-b)[7])
    timings[family]={seeds,overlaysPerPair:operations.length+2*rounds,sums,medianMs,samples}
  }
  return timings
}
