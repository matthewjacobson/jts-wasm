import {generator} from './cases.mjs'

// Compare polygonal coverage. Keep any extra lines/points in the actual
// geometry for validity checks and the next overlay in the chain.
export function polygons(g,out=[]) {
  if (g.isEmpty() || g.getDimension()<2) return out
  if (g.getGeometryType()==='Polygon') {
    const rings=[g.getExteriorRing().toFloat64Array()]
    for(let i=0;i<g.getNumInteriorRing();i++) rings.push(g.getInteriorRingN(i).toFloat64Array())
    out.push(rings)
  } else {
    for(let i=0;i<g.getNumGeometries();i++) polygons(g.getGeometryN(i),out)
  }
  return out
}

const flatten=rings=>rings.map(r=>[...r,r[0]].flat())
// Each coordinate lives in a common power-of-two lattice. Translate and
// accumulate twice the exact area in lattice units, even for thin slivers.
export function twiceArea(polys,{origin,originX,step}) {
  let sum=0n
  for(const rings of polys) for(const [index,r] of rings.entries()) {
    let area=0n,x=0n,y=0n
    for(let k=0;k<r.length;k+=2) {
      const u=BigInt((r[k]-originX)/step),v=BigInt((r[k+1]-origin)/step)
      area+=x*v-y*u
      x=u
      y=v
    }
    if(area<0n) area=-area
    sum+=index===0?area:-area
  }
  return sum
}

function expected(op,a,b) {
  switch(op) {
    case 'intersection': return a & b
    case 'union': return a | b
    case 'cut':
    case 'difference': return a & ~b
    case 'xor': return a ^ b
    case 'restore': return a
    default: throw Error(op)
  }
}

// Vertical edges toggle the fill of a row. Ranks avoid taking midpoints
// between adjacent doubles. Reject results outside the source lattice.
function cells(a,b) {
  const ranks=axis=>{
    const coords=[...a,...b].flat().filter((_,i)=>i%2===axis)
    return new Map([...new Set(coords)].sort((x,y)=>x-y).map((v,i)=>[v,i]))
  }
  const xs=ranks(0),ys=ranks(1)
  function mask(rings) {
    const rows=Array(ys.size).fill(0n)
    // Flip every interval to the right of each crossing. A bit per
    // interval preserves arbitrarily narrow slivers.
    for(const r of rings) for(let k=2;k<r.length;k+=2) {
      const x=xs.get(r[k]),y=ys.get(r[k+1]),prev=ys.get(r[k-1])
      if(x===undefined || y===undefined || prev===undefined) return null
      if(prev===y) continue
      if(r[k]!==r[k-2]) return null
      const bit=(1n<<BigInt(xs.size))-(1n<<BigInt(x))
      for(let j=Math.min(y,prev);j<Math.max(y,prev);j++) rows[j]^=bit
    }
    return rows
  }
  const l=mask(a),r=mask(b)
  return (op,rings)=>{
    const actual=mask(rings)
    return actual!==null && actual.every((v,j)=>v===expected(op,l[j],r[j]))
  }
}

export function inside(rings,x,y,clearance=0) {
  let hit=0
  for(const r of rings) for(let k=2;k<r.length;k+=2) {
    const u=r[k-2],v=r[k-1],dx=r[k]-u,dy=r[k+1]-v
    const cross=(x-u)*dy-(y-v)*dx
    if(clearance && Math.abs(cross)<=clearance*Math.hypot(dx,dy)) return null
    if((v>y)!==(r[k+1]>y) && (cross<0)===(dy>0)) hit^=1
  }
  return hit
}

// Only sample points well away from source edges. Do all subtractions
// locally so a large translation doesn't swamp the small differences.
function probes(a,b,{origin,originX,seed,step,scale}) {
  const rand=generator(seed^0x29375631), points=[]
  const clearance=2*Math.max(step,scale?1/scale:0)
  for(let i=0;i<256 && points.length<64;i++) {
    const x=originX+16+rand(1280)/4,y=origin+16+rand(1088)/4
    const l=inside(a,x,y,clearance),r=inside(b,x,y,clearance)
    if(l!==null&&r!==null) points.push([x,y,l,r])
  }
  if(points.length<32) throw Error('Insufficient coverage samples')
  return (op,rings)=>points.every(([x,y,l,r])=>inside(rings,x,y)===expected(op,l,r))
}

export function oracle(fixture) {
  const {step,comb,scale}=fixture
  const snap=rings=>flatten(rings).map(r=>r.map(x=>scale?Math.round(x*scale)/scale:x))
  // All test scales are powers of two, so the product is exact. JS round
  // has no signed-long saturation. Only combs have off-grid inputs.
  const a=snap(fixture.a),b=snap(fixture.b)
  const check=comb?cells(a,b):probes(a,b,fixture)
  const initial=twiceArea([a],fixture)
  return (g,op)=>{
    const polys=polygons(g),area=twiceArea(polys,fixture)
    return {
      coverage:check(op,polys.flat()),
      areaExact:g.getArea()===Number(area)*step*step/2,
      relativeDrift:Number(area-initial)/Number(initial),
      parts:polys.length,holes:polys.reduce((n,r)=>n+r.length-1,0)
    }
  }
}
