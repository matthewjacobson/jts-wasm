import {polygon,other,denseA,denseB} from '../cases.js'
import {sample} from './intersection-cases.mjs'

const grid=vertical=>'MULTILINESTRING ('+Array.from({length:20},(_,i)=>vertical?
  '('+i+' -1,'+(i+0.25)+' 21)':'(-1 '+i+',21 '+(i+0.375)+')').join(',')+')'
function fixture({read,jts},name) {
  if (['grid','polygon','dense'].includes(name)) {
    const [a,b]=(name==='grid'?[grid(false),grid(true)]:name==='dense'?[denseA,denseB]:[polygon,other]).map(wkt=>read(wkt))
    return name==='grid'?()=>a.intersection(b).getNumPoints():()=>a.intersection(b).getArea()
  }
  const pairs=Array.from({length:128},(_,i)=>{
    const row=sample(name,381191+i)
    return Array.from({length:4},(_,k)=>new jts.geom.Coordinate(row[2*k],row[2*k+1]))
  })
  const intersect=jts.algorithm.Intersection.intersection
  return i=>intersect(...pairs[i%pairs.length]).getX()
}
export function measure(engines) {
  const assert=value=>{ if (!value) throw Error('Inconsistent benchmark result') }
  const timings={}
  for (const [name,n] of [['ordinary',2048],['nearParallel',2048],['polygon',50],['dense',6],['grid',3]]) {
    const runs=engines.map(e=>fixture(e,name))
    const samples=runs.map(()=>[]), sums=[]
    for(let r=0;r<20;r++) {
      for(let k=0;k<runs.length;k++) {
        const j=(r+k)%runs.length, fn=runs[j]
        let sum=0
        const start=performance.now()
        for(let i=0;i<n;i++) sum+=fn(i)
        const ms=(performance.now()-start)/n
        if(r===0) sums[j]=sum
        assert(Number.isFinite(sum)&&sum===sums[j])
        if(r>=5) samples[j].push(ms)
      }
    }
    assert(sums[0]===sums[1])
    assert(sums[3]===sums[4])
    if(name==='grid') assert(sums.every(s=>s===n*400))
    if(name==='dense'||name==='polygon') assert(sums.every(s=>s>0&&Math.abs(s/sums[0]-1)<1e-10))
    const medianMs=samples.map(s=>s.toSorted((a,b)=>a-b)[7])
    timings[name]={n,sums,medianMs,samples}
  }
  return timings
}
