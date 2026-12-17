// Independent of JTS and the vertical-slab topology reference. Split each
// input segment where another boundary meets it. An open piece survives
// exactly when A && (!B || C) differs on its two sides. Inputs are valid,
// simple polygon rings, unclosed, integer coordinates in [-512,512].
import assert from 'node:assert/strict'

const cross=(x,y,u,v)=>x*v-y*u
const restoration=m=>!!((m&1) && (!(m&2) || (m&4)))
const gcd=(a,b)=>b?gcd(b,a%b):a
const abs=v=>v<0?-v:v,sign=v=>v/abs(v)
const min=(a,b)=>a<b?a:b,max=(a,b)=>a>b?a:b
const node=(x,y,d,unit)=>{
  const g=gcd(gcd(abs(x),abs(y)),d)
  return {x:Number(x)/Number(d)/Number(unit),y:Number(y)/Number(d)/Number(unit),nx:x/g,ny:y/g,d:d/g*unit}
}
const key=p=>p.nx+','+p.ny+','+p.d

function edgesOf(rings,bit,shells,unit) {
  const edges=[]
  for(const [k,r] of rings.entries()){
    assert(r.length>=3 && r.length<=4096)
    assert(r.every(p=>p.length===2 && p.every(x=>Number.isInteger(x*unit)&&abs(x)<=512)))
    let area=unit===1?0:0n
    const first=edges.length
    const vertices=unit===1?r:r.map(p=>p.map(v=>BigInt(v*unit)))
    for(let i=0;i<r.length;i++){
      const [x,y]=vertices[i],[u,v]=vertices[(i+1)%r.length]
      if(x===u&&y===v)continue
      area+=cross(x,y,u,v)
      edges.push({x,y,u,v,dx:u-x,dy:v-y,bit,cuts:unit===1?[[0,1],[1,1]]:[[0n,1n],[1n,1n]]})
    }
    assert(area)
    for(let i=first;i<edges.length;i++)edges[i].left=(area>0)===shells.includes(k)
  }
  return edges
}
function split(a,b) {
  if(max(a.x,a.u)<min(b.x,b.u)||min(a.x,a.u)>max(b.x,b.u)||
     max(a.y,a.v)<min(b.y,b.v)||min(a.y,a.v)>max(b.y,b.v))return
  const dx=b.x-a.x,dy=b.y-a.y
  const det=cross(a.dx,a.dy,b.dx,b.dy)
  const p=cross(dx,dy,b.dx,b.dy),q=cross(dx,dy,a.dx,a.dy)
  if(det){
    const d=abs(det),s=p*sign(det),t=q*sign(det)
    if(s<0||s>d||t<0||t>d)return
    if(s&&s<d)a.cuts.push([s,d])
    if(t&&t<d)b.cuts.push([t,d])
  }else if(!p){
    function add(e,x,y){
      const n=e.dx?x-e.x:y-e.y,d=e.dx||e.dy
      if(n*sign(d)>0&&abs(n)<abs(d))e.cuts.push([abs(n),abs(d)])
    }
    add(a,b.x,b.y);add(a,b.u,b.v);add(b,a.x,a.y);add(b,a.u,a.v)
  }
}
// At an interior mediant, return side bits 1 (left), 2 (right), 3 (both).
// A coincident edge with a lower source id already owns this piece.
// det <= 2^21, mediant denominator <= 2^22, point coordinates <= 2^31,
// and ray-test cross products <= 2^43. All are exact JS integers.
function sides(edges,e,x,y,d) {
  let inside=false
  for(const f of edges){
    if(y<min(f.y,f.v)*d||y>max(f.y,f.v)*d)continue
    const turn=cross(f.dx,f.dy,x-f.x*d,y-f.y*d)
    if(!turn&&x>=min(f.x,f.u)*d&&x<=max(f.x,f.u)*d){
      if(f.bit<e.bit)return -1
      return (f.dx*e.dx+f.dy*e.dy>0)===f.left?1:2
    }
    if((f.y*d>y)!==(f.v*d>y)&&(turn>0)===(f.dy>0))inside=!inside
  }
  return inside?3:0
}

export function boundary(shapes,shells=[0],selected=restoration,unit=1) {
  if(selected===restoration)assert.equal(shapes.length,3)
  const scale=unit===1?1:BigInt(unit)
  const groups=shapes.map((rings,i)=>edgesOf(rings,1<<i,shells,unit))
  for(let i=0;i<groups.length;i++)for(let j=0;j<i;j++)
    for(const a of groups[i])for(const b of groups[j])split(a,b)
  const edges=[],vertices=new Map()
  function include(a,b){
    edges.push([a,b])
    for(const [p,sign] of [[a,1],[b,-1]]){
      const id=key(p)
      if(!vertices.has(id))vertices.set(id,{p,degree:0,balance:0})
      const v=vertices.get(id)
      v.degree++
      v.balance+=sign
    }
  }
  const order=([a,b],[c,d])=>a*d-b*c
  for(const group of groups)for(const e of group){
    const at=([n,d])=>node(e.x*d+e.dx*n,e.y*d+e.dy*n,d,scale)
    e.cuts.sort((a,b)=>Number(order(a,b)))
    pieces:for(let i=1;i<e.cuts.length;i++){
      const a=e.cuts[i-1],b=e.cuts[i]
      if(!order(a,b))continue
      const n=a[0]+b[0],d=a[1]+b[1]
      let left=e.left?e.bit:0,right=e.left?0:e.bit
      for(const [j,other] of groups.entries()){
        if(other===group)continue
        const mask=sides(other,e,e.x*d+e.dx*n,e.y*d+e.dy*n,d,scale)
        if(mask<0)continue pieces
        if(mask&1)left|=1<<j
        if(mask&2)right|=1<<j
      }
      if(selected(left)!==selected(right)){
        if(selected(left))include(at(a),at(b))
        else include(at(b),at(a))
      }
    }
  }
  const contacts=[]
  for(const v of vertices.values()){
    assert.equal(v.balance,0,'Unbalanced reference vertex')
    if(v.degree>2)contacts.push({p:v.p,degree:v.degree})
  }
  // Independent integral cross-check against the slab oracle.
  const area=edges.reduce((sum,[a,b])=>sum+cross(a.x,a.y,b.x,b.y),0)/2
  return {edges,contacts,area}
}
