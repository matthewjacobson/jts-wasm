import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'

const zero=[0n,1n],one=[1n,1n]
const less=([x,y],[u,v])=>x*v<u*y
const grid=(x,y)=>({nx:BigInt(x),ny:BigInt(y),d:1n})
// Clip segment ab to the closed one-cell square around p.
function interval(a,b,p){
  let lo=zero,hi=one
  for(const axis of ['nx','ny'])for(const sign of [-1n,1n]){
    const f=q=>(q.d*p.d+sign*(q[axis]*p.d-p[axis]*q.d))
    const s=f(a)*b.d,t=f(b)*a.d
    if(s<0n && t<0n)return
    if(s<0n && less(lo,[-s,t-s]))lo=[-s,t-s]
    if(t<0n && less([s,s-t],hi))hi=[s,s-t]
  }
  if(!less(hi,lo))return [lo,hi]
}
// Match a chain to one segment in order. The earliest feasible position
// leaves the maximum interval for the next vertex. Between matches, linear
// interpolation keeps both coordinate errors inside the same convex box.
function chain(a,b,points){
  let at=zero
  for(const p of points){
    const range=interval(a,b,p)
    if(!range||less(range[1],at))return false
    if(less(at,range[0]))at=range[0]
  }
  return true
}
function certify(original,projected){
  const retained=new Map(projected.filter(v=>v.id!==undefined).map(v=>[v.id,v]))
  const start=original.findIndex(v=>retained.has(v.id))
  assert(start>=0)
  const rotate=(r,i)=>[...r.slice(i),...r.slice(0,i+1)]
  const ring=rotate(original,start),out=rotate(projected,projected.indexOf(retained.get(ring[0].id)))
  let last=0,cursor=0
  for(let k=1;k<ring.length;k++){
    const v=ring[k],q=retained.get(v.id)
    if(!q){assert(!v.fixed);continue}
    assert(interval(q,q,v))
    if(v.fixed)assert(v.nx===q.nx*v.d && v.ny===q.ny*v.d)
    const j=out.indexOf(q,cursor+1)
    assert(j>cursor)
    // A support has no original ID. It must match the interior of an
    // original segment. Multiple supports can lie on the same segment,
    // in strictly increasing order, never splitting an original node.
    function match(edge,pos,lower){
      if(pos===j-1)return chain(out[pos],q,ring.slice(edge+1,k))
      const support=out[pos+1]
      assert.equal(support.id,undefined)
      for(let i=edge;i<k;i++){
        const r=interval(ring[i],ring[i+1],support)
        const start=i===edge?lower:zero
        // start is the infimum for the previous support on this edge.
        // The next upper bound must strictly exceed it even for a
        // singleton interval, and its lower bound must precede 1.
        if(!r||!less(start,r[1])||!less(r[0],one))continue
        if(chain(out[pos],support,ring.slice(edge+1,i+1)) &&
          match(i,pos+1,less(start,r[0])?r[0]:start))return true
      }
      return false
    }
    assert(match(last,cursor,zero),'no ordered one-cell correspondence')
    cursor=j
    last=k
  }
  assert.equal(cursor,out.length-1)
}

export function instrument(profile,prefix='cell',transform=s=>s){
  const source=transform(readFileSync('target/'+profile+'/index.js','utf8'))
    .replaceAll('./target/wasm/','./'+profile+'/target/wasm/')
    .replace('const reduced=groups.map',`trace={sx,sy,unit,originalCount,loops:groups.flat().map(loop=>loop.slice())}
    const reduced=groups.map`)
    .replace('const polys=groups.map(([shell,...inner])',`trace.result=groups.flat().map(r=>r.map(v=>v.id))
    const polys=groups.map(([shell,...inner])`)
    .replace('best=trial.loss','chosen=trace;best=trial.loss')
  writeFileSync('target/'+prefix+'-'+profile+'.mjs',source+'\nexport let trace,chosen\n')
  return import('../../target/'+prefix+'-'+profile+'.mjs')
}

// Match the complete directed boundary before checking individual
// ring correspondences. Preserve shell and hole order within groups.
export function originalRings(trace,ref,origin,lattice,{integerNodes=false}={}){
  const {sx,sy,unit=1,originalCount,loops}=trace
  const x=sx-origin,y=sy-origin
  const scaled=ref.edges.map(e=>e.map(p=>({x:p.x*lattice,y:p.y*lattice,
    nx:BigInt(p.nx)*BigInt(lattice),ny:BigInt(p.ny)*BigInt(lattice),d:BigInt(p.d)})))
  const vertices=[...new Map(scaled.flat().map(p=>[[p.nx,p.ny,p.d].join(),p])).values()]
  const counts=new Map()
  for(const p of loops.flat())counts.set(p,(counts.get(p)??0)+1)
  const exact=loops.map(loop=>loop.map(p=>{
    // Match by proximity only to identify a unique rational node.
    // All subsequent comparisons use integer products.
    // For integer input nodes, even the identification can be exact.
    // Scaled floating coordinates may differ by an ULP on finer grids.
    let matches
    if(integerNodes){
      const d=BigInt(p.d)
      assert.equal(p.u,Number(p.x)/Number(p.d))
      assert.equal(p.v,Number(p.y)/Number(p.d))
      const nx=BigInt(p.x)*BigInt(unit)+BigInt(x)*d
      const ny=BigInt(p.y)*BigInt(unit)+BigInt(y)*d
      matches=vertices.filter(v=>v.nx*d===nx*v.d && v.ny*d===ny*v.d)
    }else matches=vertices.filter(v=>Math.abs(v.x-p.u*unit-x)<1e-10&&Math.abs(v.y-p.v*unit-y)<1e-10)
    assert.equal(matches.length,1)
    const {nx,ny,d}=matches[0]
    return {nx,ny,d,id:p.id,fixed:p.id<originalCount,shared:counts.get(p)>1,line:!!p.line}
  }))
  const edges=new Set(scaled.map(([p,q])=>[p.nx,p.ny,p.d,q.nx,q.ny,q.d].join()))
  for(const r of exact)for(const [k,p] of r.entries()){
    const q=r[(k+1)%r.length]
    assert(edges.delete([p.nx,p.ny,p.d,q.nx,q.ny,q.d].join()))
  }
  assert.equal(edges.size,0)
  return exact
}

export function certifyRings(exact,local,result){
  const seen=new Map()
  assert.equal(local.length,exact.length)
  for(const [index,r] of local.entries()){
    const output=r.map(([i,j],k)=>({...grid(i,j),id:result[index][k]}))
    for(const p of exact[index])if(p.shared){
      const q=output.find(v=>v.id===p.id)
      assert(q)
      if(seen.has(p.id))assert.deepEqual(seen.get(p.id),q)
      seen.set(p.id,q)
    }
    certify(exact[index],output)
  }
}
