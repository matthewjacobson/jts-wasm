import {prepareExpression} from './expression-cases.mjs'
export function measure(engines,fixtures){
  const timings={}
  for(const [name,frame,count=32,seed=33000000,label=name+'-'+frame,limits] of fixtures){
    const cases=[],excluded=[],batches=engines.map(()=>[])
    // Keep timings paired. Record any preflight rejection and try the
    // next seed rather than timing an exception against a geometry.
    for(let i=0;cases.length<count;i++){
      if(i>=(Array.isArray(seed)?seed.length:count*4))throw Error('Insufficient valid pairs for '+name+'/'+frame)
      const args=[name,frame,Array.isArray(seed)?seed[i]:seed+2*i]
      const pair=engines.map((engine,j)=>prepareExpression(engine,...args,limits?.[j]))
      const errors=pair.map(fn=>{
        try {return fn().isValid()?null:'invalid'}
        catch(e){return String(e).slice(0,160)}
      })
      if(errors.some(Boolean)){excluded.push({args,errors});continue}
      cases.push(args)
      pair.forEach((fn,j)=>batches[j].push(fn))
    }
    const runs=batches.map(batch=>()=>batch.reduce((s,fn)=>s+fn().getArea(),0))
    const sums=runs.map(run=>run()),samples=[[],[]]
    for(let r=0;r<26;r++)for(let k=0;k<2;k++){
      const j=(r+k)%2,start=performance.now(),sum=runs[j]()
      const ms=(performance.now()-start)/cases.length
      if(sum!==sums[j]||!Number.isFinite(sum)||sum<=0)throw Error('Unstable '+name)
      if(r>=5)samples[j].push(ms)
    }
    const medianMs=samples.map(s=>s.toSorted((a,b)=>a-b)[10])
    timings[label]={cases,limits,excluded,medianMs,sums,samples}
  }
  return timings
}
