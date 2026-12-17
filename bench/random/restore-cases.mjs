import {sample,wkt} from './topology-cases.mjs'

export const witnesses=[
  ['fixedStars',953172],
  ...[953108,953110,953114,953186].map(seed=>['translatedStars',seed])
]
export function triple(family,seed) {
  const {a,b,scale,origin}=sample(family,seed)
  return {rings:[a,b,sample(family,seed+9173).b],scale,origin}
}
export function prepare(engine,family,seed) {
  const {rings,scale}=triple(family,seed)
  const inputs=rings.map(r=>engine.read(wkt(r)))
  return {inputs,scale}
}
export function restore(engine,{inputs,scale},cycles=1) {
  const [a,b,c]=engine.overlaySources(inputs,scale)
  if(!c) return a.intersection(b).toGeometry()
  const patch=a.intersection(b).intersection(c)
  let state=a,g
  for(let i=0;i<cycles;i++) {
    state=state.difference(b).union(patch)
    g=state.toGeometry()
  }
  return g
}
