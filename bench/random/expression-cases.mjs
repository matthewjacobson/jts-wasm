import {generator} from './cases.mjs'
import {familyShapes,sourceWkt,shellIndices} from './routine-families.mjs'

// The independent references use ordinary booleans on source membership.
export const expressions={
  restore:['nearCopies',3,([a,b,c])=>a.difference(b.difference(c)),(a,b,c)=>a&&(!b||c)],
  majority:['diamonds',3,([a,b,c])=>a.intersection(b).union(c.intersection(a.union(b))),
    (a,b,c)=>Number(a)+Number(b)+Number(c)>=2],
  cut:['diamonds',4,([a,b,c,d])=>a.union(b).difference(c.intersection(d)),(a,b,c,d)=>(a||b)&&!(c&&d)],
  parity:['nearCopies',4,([a,b,c,d])=>a.symDifference(b).intersection(c.union(d)),(a,b,c,d)=>a!==b&&(c||d)],
  five:['parcels',5,([a,b,c,d,e])=>a.intersection(b.union(c)).symDifference(d.difference(e)),
    (a,b,c,d,e)=>(a&&(b||c))!==(d&&!e)],
  six:['diamonds',6,([a,b,c,d,e,f])=>a.union(b).difference(c.union(d)).union(e.intersection(f)),
    (a,b,c,d,e,f)=>((a||b)&&!(c||d))||(e&&f)]
}
// The frame has its own hole away from the cuts. Interior slivers of
// the subtracted expression become holes, sometimes with islands.
export const complexExpressions={
  voids:['frame',3,([a,b,c])=>c.difference(a.symDifference(b)),(a,b,c)=>c&&a===b],
  pierce:['frame',4,([a,b,c,d])=>d.difference(a.symDifference(b).intersection(c)),
    (a,b,c,d)=>d&&!(a!==b&&c)],
  windows:['frame',5,([a,b,c,d,e])=>e.difference(a.symDifference(b).intersection(c.union(d))),
    (a,b,c,d,e)=>e&&!(a!==b&&(c||d))],
  nested:['frame',6,([a,b,c,d,e,f])=>f.difference(a.symDifference(b).intersection(c.union(d)).symDifference(e)),
    (a,b,c,d,e,f)=>f&&((a!==b&&(c||d))===e)],
  weave:['nearCopies',6,([a,b,c,d,e,f])=>a.symDifference(b).intersection(c.union(d)).symDifference(e.difference(f)),
    (a,b,c,d,e,f)=>(a!==b&&(c||d))!==(e&&!f)],
  islands:['islands',5,...expressions.five.slice(2)]
}
export const frames={
  integer:{origin:512,unit:1,lattice:2**43,steps:8},
  float:{origin:512,unit:2**43,lattice:2**43,steps:8},
  tenths:{origin:512,unit:1,lattice:1,steps:1,scale:10},
  offset:{origin:10**11,unit:1,lattice:1,steps:1,scale:10},
  fine:{origin:512,unit:1,lattice:10,steps:1,scale:1000}
}
const outputFrames={
  minusTrillion:{origin:-(10**13),unit:1,lattice:1,steps:1,scale:10},
  doubleTrillion:{origin:2*10**13,unit:1,lattice:1,steps:1,scale:10},
  halfTrillion:{origin:5*10**12,unit:1,lattice:1,steps:1,scale:10},
  negative:{origin:-(10**11),unit:1,lattice:1,steps:1,scale:10},
  far:{origin:10**12,unit:1,lattice:1,steps:1,scale:10},
  extreme:{origin:10**13,unit:1,lattice:1,steps:1,scale:10},
  farFine:{origin:10**13,unit:1,lattice:10,steps:1,scale:1000}
}
export const geo=[-122.4,37.7]
export function fixture(name,frame,seed){
  const [family,count,apply,test]=expressions[name]??complexExpressions[name]
  const geographic=frame==='geographic'
  const {origin,unit,lattice,steps,scale}=geographic
    ? {origin:0,unit:2**27,lattice:2**27,steps:16}:frames[frame]??outputFrames[frame]
  const rand=generator(seed+1771)
  const kind=family==='frame'?'nearCopies':family
  const raw=familyShapes(kind,seed).concat(familyShapes(kind,seed+99173)).slice(0,count)
  if(family==='frame')raw[count-1]=[
    [[20,20],[380,20],[380,380],[20,380]],
    [[40,40],[40,75],[75,75],[75,40]]
  ]
  // Normalize stored doubles by a power of two. Subtraction is exact
  // inside these binades, including for the negative longitude.
  const shapes=geographic?raw.map(p=>p.map(r=>r.map(point=>point.map((v,j)=>
    (((Math.round(geo[j]*1e6)+v)/1e6)-geo[j])*2**20)))):unit===1?raw:raw.map(p=>p.map(r=>r.map(point=>point.map(v=>
    (origin+v+(rand(2000001)-1000000)/10000003)-origin))))
  const values=Array.from({length:1<<count},(_,m)=>test(...raw.map((_,i)=>!!(m&(1<<i)))))
  const world=(x,j)=>geographic?geo[j]+x/2**20:scale?(origin+lattice*x)/scale:origin+x
  const text=shapes.map(p=>sourceWkt(kind,p.map(r=>r.map(point=>point.map(world)))))
  return {text,shapes,shells:shellIndices(kind),unit,scale,origin,lattice,steps,apply,selected:m=>values[m]}
}
export function prepareExpression(engine,name,frame,seed,limit){
  const {text,scale,apply}=fixture(name,frame,seed)
  const inputs=text.map(t=>engine.read(t))
  if(limit?.retry)return ()=>{
    const expr=apply(engine.overlaySources(inputs,scale))
    const result=expr.toAdaptiveGeometry(limit.retry)
    return (result.unresolved?expr.toAdaptiveGeometry(limit.max):result).geometry
  }
  if(limit?.scoring)return ()=>apply(engine.overlaySources(inputs,scale))
    .toAdaptiveGeometry(limit.max,{preferredRefinements:limit.prefer,relativeAreaTolerance:limit.tolerance,areaScoring:limit.scoring}).geometry
  if(limit?.prefer)return ()=>apply(engine.overlaySources(inputs,scale))
    .toAdaptiveGeometry(limit.max,{preferredRefinements:limit.prefer,relativeAreaTolerance:limit.tolerance}).geometry
  if(limit!=null)return ()=>apply(engine.overlaySources(inputs,scale)).toAdaptiveGeometry(limit).geometry
  return ()=>apply(engine.overlaySources(inputs,scale)).toGeometry()
}
