import assert from 'node:assert/strict'

// Independent reference for small *integer* test inputs, before any grid
// constraints. Decompose A minus (B minus C) into open vertical bands.
// Store each rational as [numerator, positive denominator]. The operand
// bound keeps line coefficients, intersections and mediants exact integers.
// Only comparisons of two height ratios need larger cross products.
const compare=([a,b],[c,d])=>{
  const diff=BigInt(a)*BigInt(d)-BigInt(c)*BigInt(b)
  return diff<0n?-1:diff>0n?1:0
}
const value=([n,d])=>Number(n)/Number(d)
const yAt=({m,b,d},[p,q])=>[m*p+b*q,d*q]
const restoration=mask=>(mask&1) && (!(mask&2) || (mask&4))

function root(node) {
  while(node.parent) {
    if(node.parent.parent) node.parent=node.parent.parent
    node=node.parent
  }
  return node
}

function join(left,right) {
  // Point-only contacts do not connect open interiors.
  for(const a of left) for(const b of right) {
    if(compare(a.lo,a.hi)>=0 || compare(b.bottom,b.top)>=0 ||
       compare(a.lo,b.top)>=0 || compare(b.bottom,a.hi)>=0) continue
    const p=root(a),q=root(b)
    if(p!==q) p.parent=q
  }
}

// Count open complementary components separately for each polygon.
// A hole meeting another ring at just a point is still a distinct hole.
// Other polygon components, even islands in holes, do not change this count.
function holeCount(slabs,unit) {
  const floor=[-513,1],ceiling=[513,1]
  if(unit!==1){floor[0]=-513n*BigInt(unit);ceiling[0]=-floor[0]}
  const outside={lo:floor,hi:ceiling,bottom:floor,top:ceiling}
  let last=[outside]
  const nodes=[outside]
  for(const bands of slabs) {
    const gaps=[]
    let lo=floor,bottom=floor
    for(const band of bands) {
      gaps.push({bottom,top:band.bottom,lo,hi:band.lo})
      bottom=band.top
      lo=band.hi
    }
    gaps.push({bottom,top:ceiling,lo,hi:ceiling})
    join(last,gaps)
    nodes.push(...gaps)
    last=gaps
  }
  join(last,[outside])
  return nodes.filter(n=>!n.parent).length-1
}

export function reference(shapes,selected=restoration,unit=1) {
  if(selected===restoration)assert.equal(shapes.length,3)
  const one=unit===1?1:1n
  const edges=[],xs=[]
  for(const [index,rings] of shapes.entries()) for(const ring of rings) {
    for(let i=0;i<ring.length;i++) {
      let [x,y]=ring[i],[u,v]=ring[(i+1)%ring.length]
      assert([x,y].every(n=>Number.isInteger(n*unit) && Math.abs(n)<=512))
      if(unit!==1) {
        x=BigInt(x*unit);y=BigInt(y*unit);u=BigInt(u*unit);v=BigInt(v*unit)
      }
      xs.push([x,one])
      if(x===u) continue
      if(x>u) [x,y,u,v]=[u,v,x,y]
      // y = (m*x + b) / d.
      const e={x,u,m:v-y,b:y*u-v*x,d:u-x,bit:1<<index}
      for(const f of edges) {
        if(e.bit===f.bit || x>=f.u || u<=f.x) continue
        let p=f.b*e.d-e.b*f.d,q=e.m*f.d-f.m*e.d
        if(q<0) { q=-q; p=-p }
        if(q && p>(x>f.x?x:f.x)*q && p<(u<f.u?u:f.u)*q) xs.push([p,q])
      }
      edges.push(e)
    }
  }
  xs.sort(compare)
  const slabs=[]
  let previous=[],area=0,compensation=0
  for(let i=1;i<xs.length;i++) {
    const left=xs[i-1],right=xs[i]
    if(!compare(left,right)) continue
    const p=left[0]+right[0],q=left[1]+right[1]
    const cuts=edges.filter(e=>e.x*q<p && p<e.u*q)
      .map(e=>({e,y:yAt(e,[p,q])})).sort((a,b)=>compare(a.y,b.y))
    const bands=[]
    let mask=0,bottom
    for(let j=0;j<cuts.length;) {
      const {e,y}=cuts[j]
      const before=selected(mask)
      do { mask^=cuts[j++].e.bit } while(j<cuts.length && !compare(y,cuts[j].y))
      if(!before && selected(mask)) bottom=e
      if(!before || selected(mask)) continue
      const lo=yAt(bottom,left),hi=yAt(e,left)
      const node={bottom:lo,top:hi,lo:yAt(bottom,right),hi:yAt(e,right)}
      bands.push(node)
      // Floating arithmetic is used only to report trapezoid areas.
      const increment=(value(right)-value(left))*(value(hi)-value(lo)+value(node.hi)-value(node.lo))/2-compensation
      const next=area+increment
      compensation=(next-area)-increment
      area=next
    }
    assert.equal(mask,0)
    join(previous,bands)
    slabs.push(bands)
    previous=bands
  }
  const components=new Map()
  for(let i=0;i<slabs.length;i++) for(const band of slabs[i]) {
    const r=root(band)
    if(!components.has(r)) components.set(r,new Map())
    const group=components.get(r)
    if(!group.has(i)) group.set(i,[])
    group.get(i).push(band)
  }
  const holes=Array.from(components.values(),group=>holeCount(group.values(),unit)).sort((a,b)=>a-b)
  return {holes,area:area/unit/unit}
}
