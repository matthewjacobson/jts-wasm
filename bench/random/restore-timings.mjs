import {prepare,witnesses,restore} from './restore-cases.mjs'
import {familyShapes,ringsPlan,frames,sourceWkt} from './routine-families.mjs'
import {corridor,corridorRun} from './preserve-corridors.mjs'

function workload(engine,name,cases) {
  if(name==='bridge') {
    const fixtures=cases.map(([,seed])=>corridor(engine,seed,'ulp',false))
    return ()=>{
      let total=0
      for(const f of fixtures) corridorRun(engine,f,true,16,g=>{total+=g.getArea()})
      return total
    }
  }
  const fixtures=cases.map(([family,seed,frame='ordinary'])=>{
    if(family==='stars'||!Object.hasOwn(ringsPlan,family))return prepare(engine,family,seed)
    const {origin,scale}=frames[frame]
    const inputs=familyShapes(family,seed).map(p=>engine.read(sourceWkt(family,
      p.map(r=>r.map(([x,y])=>[x+origin,y+origin])))))
    return {inputs,scale}
  })
  if(name==='two') for(const f of fixtures) f.inputs.pop()
  const run=f=>restore(engine,f,name==='repeat'?8:1)
  for(const f of fixtures) if(!run(f).isValid()) throw Error('Invalid preflight '+name)
  return ()=>fixtures.reduce((sum,f)=>sum+run(f).getArea(),0)
}

export function measure(engines,fixtures={}) {
  const timings={}
  for(const name of fixtures.selected??['two','stars','fixedStars','translatedStars','witnesses',...(fixtures.misses?Object.keys(fixtures):['fallback']),'repeat','bridge']) {
    const family=name.endsWith('Stars')?name:'stars'
    const cases=fixtures[name]??(name==='witnesses'?witnesses:
      name==='fallback'?[953104,953113,953138,953144,953172].map(i=>['translatedStars',i]):
      name==='translatedStars'?Array.from({length:100},(_,i)=>[family,953101+i]):
      Array.from({length:16},(_,i)=>[family,953101+7*i]))
    const runs=engines.map(engine=>workload(engine,name,cases))
    const sums=runs.map(run=>run()),samples=[[],[]]
    for(let r=0;r<26;r++) for(let k=0;k<2;k++) {
      const j=(r+k)%2,start=performance.now(),sum=runs[j]()
      const ms=(performance.now()-start)/cases.length
      if(sum!==sums[j]||!Number.isFinite(sum)||sum<=0) throw Error('Unstable '+name)
      if(r>=5) samples[j].push(ms)
    }
    const medianMs=samples.map(s=>s.toSorted((a,b)=>a-b)[10])
    timings[name]={cases,medianMs,sums,samples}
  }
  return timings
}
