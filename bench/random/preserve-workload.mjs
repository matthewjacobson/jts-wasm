import {prepare,rounds,operations} from './topology-cases.mjs'

// Parse outside timing. Start with fresh snapshots for each measured chain.
// Materialize every requested result in both modes, including the cuts.
export function workload(engine,f,planned) {
  const {a,b}=prepare(engine,f)
  return (visit,cycles=rounds)=>{
    const [x,y]=planned?engine.overlaySources([a,b],f.scale):[a,b]
    function apply(left,right,op,label=op,i=0) {
      const result=planned?left[op](right):engine.robustOverlay(left,right,op,f.scale)
      visit(label,planned?result.toGeometry():result,i)
      return result
    }
    const intersection=apply(x,y,'intersection')
    if(cycles===0) return
    for(const op of operations.slice(1)) apply(x,y,op==='xor'?'symDifference':op,op)
    let state=x
    for(let i=1;i<=cycles;i++) {
      state=apply(state,y,'difference','cut',i)
      state=apply(state,intersection,'union','restore',i)
    }
  }
}
