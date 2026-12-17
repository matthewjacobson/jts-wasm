// Independent obstructions for the archived weave inputs. No engine imports.
// Model: distinct mandatory junctions, pinned source corners, ordered arcs
// with strictly interior supports, and one cell per axis in both frames.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {boundary} from './boundary-oracle.mjs'
import {fixture} from './expression-cases.mjs'

const key=p=>[p.nx,p.ny,p.d].join(',')
const abs=x=>x<0n?-x:x
function obstruction(ref,f,n){
  const pins=new Set(f.shapes.flat(2).map(([x,y])=>[x,y,1].join(',')))
  const mandatory=new Map(ref.contacts.map(({p})=>[key(p),p]))
  for(const [p] of ref.edges)if(pins.has(key(p)))mandatory.set(key(p),p)
  assert(pins.has('97,101,1'))
  // Exact integer comparisons for both the ideal and the exported site.
  // Subtraction at these offsets is exact and 2^24 clears the dyadic denominator.
  function axis(num,den,pin){
    const d=BigInt(den),target=BigInt(num)*BigInt(n),sites=[]
    const center=Number(target/d)
    for(let i=center-2;i<=center+2;i++){
      const delta=abs(BigInt(i)*d-target)
      if(delta>d||pin&&delta)continue
      const index=f.origin*n+i
      assert(Number.isSafeInteger(index))
      const v=(index/(10*n)-f.origin/10)*10*n*2**24
      assert(Number.isSafeInteger(v))
      if(abs(BigInt(v)*d-target*16777216n)<=d*16777216n)sites.push(i)
    }
    return sites
  }
  const domains=new Map(),owner=new Map()
  function cover(id,seen){
    if(seen.has(id))return false
    seen.add(id)
    for(const site of domains.get(id))if(!owner.has(site)||cover(owner.get(site),seen)){
      owner.set(site,id)
      return true
    }
  }
  for(const [id,p] of mandatory){
    const sites=[]
    for(const i of axis(p.nx,p.d,pins.has(id)))for(const j of axis(p.ny,p.d,pins.has(id)))sites.push([i,j].join(','))
    domains.set(id,sites)
    const seen=new Set()
    if(!cover(id,seen)){
      const union=new Set([...seen].flatMap(k=>domains.get(k)))
      assert(union.size<seen.size)
      return {reason:'capacity',nodes:seen.size,sites:union.size,domains:Object.fromEntries([...seen].map(k=>[k,domains.get(k)]))}
    }
  }
  // Relative to the source corner, still in exact rational grid units.
  const points=new Map(ref.edges.flat().map(p=>[key(p),{
    id:key(p),x:(p.nx-97*p.d)*n,y:(p.ny-101*p.d)*n,d:p.d,required:mandatory.has(key(p))
  }]))
  const pin=points.get('97,101,1')
  const edges=ref.edges.map(e=>e.map(p=>points.get(key(p))))
  const path=(...ps)=>ps.slice(1).every((q,i)=>edges.some(([a,b])=>a===ps[i]&&b===q))
  const inside=({x,y,d})=>0<x&&x<d&&0<y&&y<d
  const nodes=[...points.values()].filter(p=>p.required)
  // A small cycle needs all three free corners of the unit square.
  // A second cycle from the pin shares only one of those junctions.
  for(const [p,h] of edges)if(p===pin&&h.required&&h.x>0&&h.y>0){
    for(const c of nodes.filter(inside))if(path(pin,h,c,pin))
      for(const b of nodes.filter(inside))for(const a of nodes.filter(inside))
        for(const t of points.values())if(!t.required&&inside(t)&&path(c,b,a,t,c)){
          assert.equal(new Set([pin,h,c,b,a,t]).size,6)
          // Each first ray must stay in the nonnegative quadrant. Any
          // diagonal crosses the opposite cycle's x+y=1 edge. The two
          // axes require two contacts, only c is shared.
          return {reason:'corner',cycles:[[pin,h,c],[c,b,a,t]].map(r=>r.map(p=>p.id))}
        }
  }
  // Verify all bounds used by the two-column enumeration from the exact
  // boundary. Two further paths start at p and d and go to other junctions.
  const small=nodes.filter(p=>inside(p)||p.y===0&&p.x>0&&p.x<p.d)
  for(const a of small)for(const b of small)for(const c of small)for(const d of small){
    if(!path(pin,a,b,pin)||!path(c,a,b,d,c)||a.y||c.y||!b.y||!d.y)continue
    const cluster=[pin,a,b,c,d]
    if(new Set(cluster).size!==5)continue
    const column=p=>p.x>0&&p.x<p.d&&p.y>0&&p.y<3*p.d
    function exit(start){
      for(const [u,v] of edges)if(u===start&&!v.required&&column(v))
        for(const q of nodes)if(column(q)&&!cluster.includes(q)&&path(v,q))return [start.id,v.id,q.id]
    }
    const paths=[exit(pin),exit(d)]
    if(paths.every(Boolean))return {reason:'blocked',cluster:cluster.map(p=>p.id),paths,...enumerate()}
  }
  assert.fail('No obstruction established at factor '+n)
}

// All six arcs are confined to a 2 by 3 lattice. Even with arbitrary
// supports, at most one site is free. Ignore orientation and give each
// exit an independent first step anywhere in the larger 2 by 4 strip.
function enumerate(){
  const sites=Array.from({length:10},(_,i)=>[i%2,(i>>1)-1])
  const turn=([x,y],[a,b],[c,d])=>(a-x)*(d-y)-(b-y)*(c-x)
  function clear(a,b,used,edges){
    if(used.some(q=>q!==a&&q!==b&&!turn(a,b,q)&&
      (q[0]-a[0])*(q[0]-b[0])+(q[1]-a[1])*(q[1]-b[1])<0))return false
    return !edges.some(([c,d])=>turn(a,b,c)*turn(a,b,d)<0&&turn(c,d,a)*turn(c,d,b)<0)
  }
  const p=sites[2],all=sites.slice(0,6),upper=sites.slice(2,6)
  let tried=0,planar=0,escapes=0
  for(const a of all)for(const b of upper)for(const c of all)for(const d of upper){
    const used=[p,a,b,c,d]
    if(new Set(used).size!==5)continue
    const free=all.find(q=>!used.includes(q))
    const arcs=[[p,a],[c,a],[a,b],[b,p],[b,d],[d,c]]
    for(let i=-1;i<arcs.length;i++){
      if(i>=2&&free[1]<0)continue
      const edges=arcs.slice(),taken=used.slice()
      if(i>=0){
        const [u,v]=arcs[i]
        edges.splice(i,1,[u,free],[free,v])
        taken.push(free)
      }
      tried++
      if(!edges.every(([x,y])=>clear(x,y,taken,edges)))continue
      planar++
      const escape=q=>sites.slice(2).some(u=>!taken.includes(u)&&clear(q,u,taken,edges)&&
        edges.every(([x,y])=>clear(x,y,[u],[])))
      if(escape(p)&&escape(d))escapes++
    }
  }
  assert(tried>planar&&planar>0)
  assert.equal(escapes,0)
  return {tried,planar,escapes}
}

const report=[]
for(const {name,frame,seed} of JSON.parse(readFileSync('results/range/trace.json')))if(name==='weave'){
  const f=fixture(name,frame,seed),ref=boundary(f.shapes,f.shells,f.selected)
  assert.equal(f.scale,10)
  assert.equal(f.lattice,1)
  const levels=[]
  for(let k=0;Number.isSafeInteger(f.origin*2**k);k++)levels.push({k,...obstruction(ref,f,2**k)})
  assert.equal(levels.length,frame==='doubleTrillion'?9:10)
  report.push({seed,frame,levels})
  console.log(seed,frame,levels.map(l=>l.reason).join(' '))
}
assert.equal(report.length,4)
writeFileSync('target/placement-proof.json',JSON.stringify(report,null,2)+'\n')
