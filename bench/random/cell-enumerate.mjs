// Offline feasibility study for the simple disjoint or point-touching
// shells in the archived fixtures. This file is never bundled. Enumerate
// each reduced ring independently, then join compatible embeddings.
const equal=(p,q)=>p.i===q.i&&p.j===q.j
const side=(a,b,c)=>(b.i-a.i)*(c.j-a.j)-(b.j-a.j)*(c.i-a.i)

function collide(a,b,c,d){
  if(Math.max(a.i,b.i)<Math.min(c.i,d.i)||Math.max(c.i,d.i)<Math.min(a.i,b.i)||
     Math.max(a.j,b.j)<Math.min(c.j,d.j)||Math.max(c.j,d.j)<Math.min(a.j,b.j))return false
  if(a.id===c.id||a.id===d.id||b.id===c.id||b.id===d.id){
    const p=a.id===c.id||a.id===d.id?a:b,q=p===a?b:a,r=p.id===c.id?d:c
    return !side(p,q,r)&&(q.i-p.i)*(r.i-p.i)+(q.j-p.j)*(r.j-p.j)>0
  }
  return side(a,b,c)*side(a,b,d)<=0&&side(c,d,a)*side(c,d,b)<=0
}
function inside(r,s){
  const p=r.find(v=>!s.some(q=>q.id===v.id))
  if(!p)return true
  let odd=false,a=s.at(-1)
  for(const b of s){
    if((a.j>p.j)!==(b.j>p.j)&&(side(a,b,p)>0)===(b.j>a.j))odd=!odd
    a=b
  }
  return odd
}
function compatible(r,s){
  for(const a of r)for(const b of s)if(a.id===b.id&&!equal(a,b))return false
  let a=r.at(-1)
  for(const b of r){
    let c=s.at(-1)
    for(const d of s){if(collide(a,b,c,d))return false;c=d}
    a=b
  }
  return !inside(r,s)&&!inside(s,r)
}
const abs=x=>x<0n?-x:x
function choices(p){
  const {nx,ny,d,id,fixed,shared}=p
  const radius=fixed||(!(nx%d)&&!(ny%d))?0n:d
  const candidates=[]
  for(let i=nx/d-1n;i<=nx/d+1n;i++)for(let j=ny/d-1n;j<=ny/d+1n;j++)
    if(abs(i*d-nx)<=radius && abs(j*d-ny)<=radius)
      candidates.push({i:Number(i),j:Number(j),id,keep:fixed||shared})
  return candidates
}
function enumerate(domains,merge){
  const list=[],path=[]
  function walk(k){
    if(k<domains.length){
      for(const v of domains[k]){
        path.push(v)
        walk(k+1)
        path.pop()
      }
      return
    }
    const r=[]
    for(const v of path){
      const a=r.at(-1)
      if(a&&equal(a,v)){
        if(!merge||a.keep&&v.keep)return
        if(v.keep)r[r.length-1]=v
      }else r.push(v)
    }
    if(r.length<3)return
    if(equal(r[0],r.at(-1))){
      if(!merge||r[0].keep&&r.at(-1).keep)return
      const v=r.pop()
      if(v.keep)r[0]=v
      if(r.length<3)return
    }
    let a=r.at(-1),area=0
    for(let h=0;h<r.length;h++){
      const b=r[h]
      for(let j=0;j<h;j++)if(collide(a,b,r.at(j-1),r[j]))return
      area+=a.i*b.j-a.j*b.i
      a=b
    }
    if(area>0)list.push(r)
  }
  walk(0)
  return list
}
// Merge one end of a short triangle edge into the other and add a
// support at the midpoint or one cell along its other edge.
function supports(r,domains){
  const list=[]
  for(let k=0;k<3;k++){
    const p=r[k]
    if(p.fixed||p.shared)continue
    for(const step of [1,2]){
      const h=(k+step)%3,q=r[3-k-h]
      const common=domains[h].filter(a=>domains[k].some(b=>equal(a,b)))
      if(!common.length)continue
      const dx=q.nx*p.d-p.nx*q.d,dy=q.ny*p.d-p.ny*q.d
      const len=abs(dx)>abs(dy)?abs(dx):abs(dy)
      const den=p.d*q.d
      const positions=[[1n,2n]]
      if(len>den)positions.push([den,len])
      for(const [u,v] of positions){
        const trial=domains.slice()
        trial[h]=common
        trial[k]=choices({id:Symbol(),nx:p.nx*q.d*v+dx*u,ny:p.ny*q.d*v+dy*u,d:den*v})
        list.push(...enumerate(trial,false))
      }
    }
  }
  return list
}
function possible(lists){
  if(!lists.length)return true
  const [head,...rest]=lists.toSorted((a,b)=>a.length-b.length)
  next:for(const r of head){
    const left=[]
    for(const list of rest){
      const valid=list.filter(s=>compatible(r,s))
      if(!valid.length)continue next
      left.push(valid)
    }
    if(possible(left))return true
  }
  return false
}
export function classify(loops){
  const rings=loops.map(r=>r.filter(p=>!p.line))
  const domains=rings.map(r=>r.map(choices))
  if(possible(domains.map(ds=>enumerate(ds,false))))return 'vertices'
  const merged=domains.map(ds=>enumerate(ds,true))
  if(possible(merged))return 'merge'
  const augmented=merged.map((list,i)=>rings[i].length===3?
    [...list,...supports(rings[i],domains[i])]:list)
  if(possible(augmented))return 'triangle'
  return 'unresolved'
}
