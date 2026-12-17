// Compare entire boundaries in L-infinity distance. Every output ordinate
// is on a binary lattice in these fixtures. Retain exact rational forms
// for threshold decisions, near misses and contacts.
import assert from 'node:assert/strict'

const xy=p=>[p.x,p.y]
function exact(p){
  return p.big??={x:BigInt(p.nx),y:BigInt(p.ny),d:BigInt(p.d)}
}
function near(a,b,units){
  const delta=Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))
  const guard=Number.EPSILON*2048
  if(delta<1/units-guard)return true
  if(delta>1/units+guard)return false
  const p=exact(a),q=exact(b)
  for(const k of ['x','y']){
    const n=(p[k]*q.d-q[k]*p.d)*BigInt(units)
    if(n>p.d*q.d||n< -p.d*q.d)return false
  }
  return true
}
function actualBoundary(polys,origin,scale){
  const edges=[],vertices=new Map(),contacts=[]
  let id=0
  for(const rings of polys)for(const r of rings){
    assert(r.length>=8 && r.length%2===0 && r[0]===r.at(-2) && r[1]===r.at(-1),'Unclosed output ring')
    let last
    for(let i=0;i<r.length;i+=2){
      const x=r[i]-origin,y=r[i+1]-origin,nx=x*scale,ny=y*scale
      // The pre-projection replay uses a much finer binary unit. Scaling
      // a double by a power of two is exact even beyond 53 integer bits.
      assert(Number.isInteger(nx)&&Number.isInteger(ny),'Output off the declared grid')
      const key=nx+','+ny
      if(!vertices.has(key))vertices.set(key,{x,y,nx,ny,d:scale,rings:[id]})
      const p=vertices.get(key)
      if(p.rings.at(-1)!==id)p.rings.push(id)
      if(last&&last!==p)edges.push([last,p,id])
      last=p
    }
    id++
  }
  // Valid polygon rings can also meet at a T where just one ring has
  // an explicit vertex. Compare integer lattice cross products exactly.
  if(id>1)for(const p of vertices.values()){
    for(const [a,b,ring] of edges){
      if(p.x<Math.min(a.x,b.x)||p.x>Math.max(a.x,b.x)||p.y<Math.min(a.y,b.y)||p.y>Math.max(a.y,b.y)||
          p.rings.includes(ring))continue
      const u=exact(a),v=exact(b),q=exact(p)
      if((q.x-u.x)*(v.y-u.y)===(q.y-u.y)*(v.x-u.x))p.rings.push(ring)
    }
    if(p.rings.length>1)contacts.push({p,degree:p.rings.length*2})
  }
  return {edges,contacts}
}
const lt=([n,d],[u,v])=>n*v<u*d
const zero=[0n,1n],one=[1n,1n]
// Clip AB against CD plus an axis-aligned square of radius 1/units.
// Its sides are perpendicular to X, Y and the segment normal. Keep
// rational interval endpoints so even tiny uncovered spans are detected.
function interval(a,b,c,d,units){
  a=exact(a);b=exact(b);c=exact(c);d=exact(d)
  let lo=zero,hi=one
  function clip(s,t){
    if(s<0n&&t<0n)return false
    if(s<0n){
      const lower=[-s,t-s]
      if(lt(lo,lower))lo=lower
    }
    if(t<0n){
      const upper=[s,s-t]
      if(lt(upper,hi))hi=upper
    }
    return !lt(hi,lo)
  }
  function axis(x,y){
    const dot=p=>x*p.x+y*p.y
    const l=dot(c)*d.d,h=dot(d)*c.d,scale=c.d*d.d
    const pad=((x<0n?-x:x)+(y<0n?-y:y))*scale
    const min=(l<h?l:h)*units-pad,max=(l<h?h:l)*units+pad
    const f=dot(a)*b.d*scale*units,g=dot(b)*a.d*scale*units,w=a.d*b.d
    return clip(f-min*w,g-min*w)&&clip(max*w-f,max*w-g)
  }
  return axis(1n,0n)&&axis(0n,1n)&&axis(c.y*d.d-d.y*c.d,d.x*c.d-c.x*d.d)?[lo,hi]:null
}
function check(edges,other,units){
  let count=0,first
  const pad=1/units+Number.EPSILON*2048
  next:for(const [a,b] of edges){
    const xmin=Math.min(a.x,b.x)-pad,xmax=Math.max(a.x,b.x)+pad
    const ymin=Math.min(a.y,b.y)-pad,ymax=Math.max(a.y,b.y)+pad
    const candidates=[]
    for(const edge of other){
      const c=edge[0],d=edge[1]
      if(Math.max(c.x,d.x)<xmin||Math.min(c.x,d.x)>xmax||
         Math.max(c.y,d.y)<ymin||Math.min(c.y,d.y)>ymax)continue
      // Endpoint correspondence certifies the entire straight piece by
      // convexity. Both endpoints can also lie in a single vertex square.
      if((near(a,c,units)||near(a,d,units))&&(near(b,c,units)||near(b,d,units)))continue next
      candidates.push(edge)
    }
    const spans=[]
    for(const [c,d] of candidates){
      const span=interval(a,b,c,d,BigInt(units))
      if(span)spans.push(span)
    }
    spans.sort((a,b)=>lt(a[0],b[0])?-1:lt(b[0],a[0])?1:0)
    let end=zero
    for(const [s,t] of spans){
      if(lt(end,s))break
      if(lt(end,t))end=t
    }
    if(lt(end,one)){
      count++
      first??={edge:[xy(a),xy(b)],firstGapAfter:Number(end[0])/Number(end[1])}
    }
  }
  return {count,first}
}
function compareContacts(expected,actual,units){
  const owners=new Map()
  function augment(p,seen){
    for(const q of actual){
      if(seen.has(q)||q.degree!==p.degree||!near(p.p,q.p,units))continue
      seen.add(q)
      if(!owners.has(q)||augment(owners.get(q),seen)){
        owners.set(q,p)
        return true
      }
    }
    return false
  }
  const describe=v=>({point:xy(v.p),degree:v.degree})
  const lost=expected.filter(p=>!augment(p,new Set())).map(describe)
  const gained=actual.filter(q=>!owners.has(q)).map(describe)
  return {lost,gained}
}
export function compareBoundary(reference,polys,origin,scale,steps=1){
  const units=scale/steps
  assert(Number.isSafeInteger(units)&&units>0)
  const actual=actualBoundary(polys,origin,scale)
  const missing=check(reference.edges,actual.edges,units)
  const extra=check(actual.edges,reference.edges,units)
  const {lost,gained}=compareContacts(reference.contacts,actual.contacts,units)
  return {missing,extra,lost,gained,segments:actual.edges.length}
}
