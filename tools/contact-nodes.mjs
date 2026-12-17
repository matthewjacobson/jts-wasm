// Look for distinct fine vertices separated by a few local rounding errors.
// This filter only triggers an investigation. Never snap by distance.
function contactNodes(api,a,b,c,fine) {
  const xy=fine.toFloat64Array()
  if (!xy.length) return
  let magnitude=0
  for (const value of xy) magnitude=Math.max(magnitude,Math.abs(value))
  const limit=8*Number.EPSILON*magnitude
  const order=Array.from({length:xy.length/2},(_,i)=>2*i).sort((i,j)=>xy[i]-xy[j])
  const candidates=new Set()
  // Bound work for dense vertical runs and large coincident collections.
  let budget=16*order.length
  for (let m=0;m<order.length;m++) {
    const i=order[m]
    for (let n=m+1;n<order.length;n++) {
      const j=order[n],dx=xy[j]-xy[i]
      if (dx>limit) break
      if (--budget<0) return
      // A short edge by itself is not evidence of a pinched ring.
      if (Math.abs(j-i)===2) continue
      const dy=Math.abs(xy[j+1]-xy[i+1])
      if (dy<=limit && (dx || dy)) {
        candidates.add(i)
        candidates.add(j)
        if (candidates.size>8) return
      }
    }
  }
  if (!candidates.size) return
  // Only A's original vertices strictly inside an original B or C segment
  // are eligible. Split that segment before its rounded cut changes slope.
  const source=a.toFloat64Array(), points=[]
  for (const i of candidates) {
    const x=xy[i],y=xy[i+1]
    if (points.some(p=>p.x===x && p.y===y)) continue
    for (let j=0;j<source.length;j+=2) if (source[j]===x && source[j+1]===y) {
      points.push({x,y,coord:new api.jts.geom.Coordinate(x,y)})
      break
    }
  }
  if (!points.length) return
  function ring(r) {
    const seq=r.getCoordinateSequence(),coords=r.getCoordinates()
    let out
    for (let k=1;k<coords.length;k++) {
      const x=seq.getX(k-1),y=seq.getY(k-1),u=seq.getX(k),v=seq.getY(k)
      const nodes=points.filter(p=>p.x>=Math.min(x,u) && p.x<=Math.max(x,u) &&
        p.y>=Math.min(y,v) && p.y<=Math.max(y,v) &&
        (p.x!==x || p.y!==y) && (p.x!==u || p.y!==v) &&
        api.jts.algorithm.Orientation.index(coords[k-1],coords[k],p.coord)===0)
      if (nodes.length) {
        out??=coords.slice(0,k)
        nodes.sort((p,q)=>x===u?(p.y-q.y)*Math.sign(v-y):(p.x-q.x)*Math.sign(u-x))
        for (const p of nodes) out.push(p.coord)
      }
      if (out) out.push(coords[k])
    }
    return out?r.getFactory().createLinearRing(out):r
  }
  function insert(g) {
    const factory=g.getFactory()
    if (g instanceof api.jts.geom.Polygon) {
      const shell=g.getExteriorRing(),outer=ring(shell)
      let changed=outer!==shell
      const holes=Array.from({length:g.getNumInteriorRing()},(_,j)=>{
        const inner=g.getInteriorRingN(j),out=ring(inner)
        if (out!==inner) changed=true
        return out
      })
      return changed?factory.createPolygon(outer,holes):g
    }
    let changed=false
    const parts=Array.from({length:g.getNumGeometries()},(_,j)=>{
      const part=g.getGeometryN(j),out=insert(part)
      if (out!==part) changed=true
      return out
    })
    return changed?factory.createMultiPolygon(parts):g
  }
  const left=insert(b),right=insert(c)
  if (left!==b || right!==c) return [left,right]
}

// Split only shared contacts before computing A - (B - C). Work on an
// exact power-of-two lattice if the local input fits one. With |x|,|y|
// <= 2^15, determinants fit 33 bits and point numerators fit 51 bits.
// An unsupported coordinate or an excessive candidate set declines the
// optimization without changing any input.
function sharedNodes(api,inputs) {
  if (inputs.reduce((n,g)=>n+g.getNumPoints(),0)>8192) return
  let max=0
  const groups=inputs.map(g=>{
    const parts=[]
    for (let i=0;i<g.getNumGeometries();i++) {
      const p=g.getGeometryN(i), rings=[]
      for (let j=-1;j<p.getNumInteriorRing();j++) {
        const ring=j<0?p.getExteriorRing():p.getInteriorRingN(j)
        const xy=ring.toFloat64Array()
        for (const v of xy) max=Math.max(max,Math.abs(v))
        rings.push({ring,xy})
      }
      parts.push({p,rings})
    }
    return parts
  })
  if (!max) return
  const unit=2**(Math.floor(Math.log2(max))-14)
  if (!Number.isFinite(2**38/unit)) return
  const segments=[[],[],[]]
  for (const [i,parts] of groups.entries()) for (const part of parts) for (const ring of part.rings) {
    const {xy}=ring
    for (let k=0;k<xy.length;k++) if (!Number.isInteger(xy[k]/=unit)) return
    for (let k=2;k<xy.length;k+=2) {
      const x=xy[k-2],y=xy[k-1],u=xy[k],v=xy[k+1]
      if (x!==u||y!==v) segments[i].push({ring,k,x,y,dx:u-x,dy:v-y,
        left:Math.min(x,u),right:Math.max(x,u),bottom:Math.min(y,v),top:Math.max(y,v)})
    }
  }
  const [a,b,c]=segments
  let work=1e6-a.length*(b.length+c.length)
  if (work<0) return
  // Consecutive segments tend to be close. Skip whole blocks while
  // preserving segment order, including endpoint and collinear ties.
  function blocks(edges,source) {
    const groups=[]
    for (let k=0;k<edges.length;k+=8) {
      const end=Math.min(k+8,edges.length)
      let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
      for (let j=k;j<end;j++) {
        const f=edges[j]
        left=Math.min(left,f.left)
        right=Math.max(right,f.right)
        bottom=Math.min(bottom,f.bottom)
        top=Math.max(top,f.top)
      }
      groups.push({source,edges,k,end,left,right,bottom,top})
    }
    return groups
  }
  const index=blocks(b,1).concat(blocks(c,2))
  const tips=[]
  let changed=false,constructed=false
  function add(s,x,y) {
    if ((x===s.x && y===s.y)||(x===s.x+s.dx && y===s.y+s.dy)) return
    // A common local ULP keeps constructed nodes on the adaptive grid
    // of the first difference, even when its operands span fewer binades.
    if (!Number.isInteger(x)||!Number.isInteger(y)) constructed=true
    x=Math.round(x*2**38)/2**38
    y=Math.round(y*2**38)/2**38
    const nodes=(s.ring.nodes??=new Map())
    if (!nodes.has(s.k)) nodes.set(s.k,[])
    nodes.get(s.k).push({x,y})
    changed=true
  }
  function align(l,r) {
    for (const [x,y] of [[l.x,l.y],[l.x+l.dx,l.y+l.dy]])
      if (x>=r.left&&x<=r.right&&y>=r.bottom&&y<=r.top) add(r,x,y)
  }
  for (const e of a) {
    const cuts=[],overlaps=[]
    for (const block of index) {
      if (block.left>e.right||block.right<e.left||block.top<e.bottom||block.bottom>e.top) continue
      const i=block.source
      for (let j=block.k;j<block.end;j++) {
        const f=block.edges[j]
        if (f.left>e.right||f.right<e.left||f.top<e.bottom||f.bottom>e.top) continue
        const u=f.x-e.x,v=f.y-e.y
        let den=e.dx*f.dy-e.dy*f.dx
        let n=u*f.dy-v*f.dx,m=u*e.dy-v*e.dx
        if (!den) {
          if (n) continue
          overlaps.push(f)
          align(e,f)
          align(f,e)
          continue
        }
        if (den<0) {den=-den;n=-n;m=-m}
        if (n<0||n>den||m<0||m>den) continue
        const x=e.x*den+n*e.dx,y=e.y*den+n*e.dy
        if (n===0||n===den) add(f,x/den,y/den)
        else if (m===0||m===den) add(e,x/den,y/den)
        // A shallow crossing amplifies a small slope change in a cut
        // edge by 1/sin(theta). Keep the original crossing when the
        // amplification exceeds eight and B - C may shorten this edge.
        else if (64*den*den < (e.dx*e.dx+e.dy*e.dy)*(f.dx*f.dx+f.dy*f.dy)) {
          const other=i===1?c:b
          if ((work-=other.length)<0) return
          let shortened=false
          for (const s of other) {
            if (s.left>f.right||s.right<f.left||s.top<f.bottom||s.bottom>f.top) continue
            const d=f.dx*s.dy-f.dy*s.dx
            if (!d) continue
            const u=s.x-f.x,v=s.y-f.y
            const t=(u*s.dy-v*s.dx)/d,h=(u*f.dy-v*f.dx)/d
            if (t<=0||t>=1||h<=0||h>=1) continue
            shortened=true
            // Splitting f can itself perturb a shallow B/C crossing.
            // Construct that crossing from its original endpoints too.
            if (64*d*d < (s.dx*s.dx+s.dy*s.dy)*(f.dx*f.dx+f.dy*f.dy)) {
              const n=u*s.dy-v*s.dx
              const px=(f.x*d+n*f.dx)/d,py=(f.y*d+n*f.dy)/d
              add(f,px,py)
              add(s,px,py)
            }
          }
          if (shortened) {
            add(e,x/den,y/den)
            add(f,x/den,y/den)
          }
        }
        // If B or C cuts both sides of an A corner, losing both crossings
        // can drop an entire island. Half-cell ties after conversion to
        // double are vulnerable to double rounding in the snap pass.
        if (n>0 && n<den && m>0 && m<den) {
          const rx=x/den*2**38,ry=y/den*2**38
          if (rx-Math.floor(rx)===0.5 || ry-Math.floor(ry)===0.5) {
            const prev=f.previous
            if (prev && prev.ring===e.ring && prev.k===e.k-2) tips.push([e.x*unit,e.y*unit])
            if (e.k===2) f.first=e.ring
            if (e.k===e.ring.xy.length-2 && f.first===e.ring) {
              tips.push([(e.x+e.dx)*unit,(e.y+e.dy)*unit])
            }
            f.previous=e
          }
        }
        cuts.push({f,n,den,x,y,i})
      }
    }
    if ((work-=cuts.length*(cuts.length+overlaps.length))<0) return
    for (let k=0;k<cuts.length;k++) {
      const {f,n,den,x,y,i}=cuts[k]
      function share(other) {
        // If B and C overlap here, both must also have identical
        // endpoints along the common interval, or splitting bends one.
        if (f.dx*other.dy===f.dy*other.dx) {
          align(f,other)
          align(other,f)
        }
        for (const s of [e,f,other]) add(s,x/den,y/den)
      }
      for (const s of overlaps) if (x>=s.left*den&&x<=s.right*den&&y>=s.bottom*den&&y<=s.top*den) share(s)
      for (let j=0;j<k;j++) {
        const t=cuts[j]
        if (i!==t.i && n*t.den===t.n*den && BigInt(n)*BigInt(t.den)===BigInt(t.n)*BigInt(den)) share(t.f)
      }
    }
  }
  // Every original A vertex outside B or inside C is in the closure
  // of A - (B - C). A retry has to recover all such missing vertices.
  // Ray crossings on the original integer lattice. The same 33-bit
  // bound as in noding keeps the determinant exact, even at vertices.
  function locate(edges,x,y) {
    let side=-1
    for (const f of edges) {
      if (y<f.bottom||y>f.top||x>f.right) continue
      const turn=f.dx*(y-f.y)-f.dy*(x-f.x)
      if (!turn && x>=f.left) return 0
      if (y<f.top && (turn>0)===(f.dy>0)) side=-side
    }
    return side
  }
  function checkTips(fine) {
    const xy=fine.toFloat64Array()
    for (const [x,y] of tips) {
      let found=false
      for (let i=0;i<xy.length;i+=2) if (xy[i]===x && xy[i+1]===y) { found=true; break }
      if (found || (locate(b,x/unit,y/unit)>=0 && locate(c,x/unit,y/unit)<=0)) continue
      const p=inputs[0].getFactory().createPoint(new api.jts.geom.Coordinate(x,y))
      if (!fine.covers(p)) return false
    }
    return true
  }
  const check=tips.length && tips.length<=16 && Number.isFinite(2**39/unit)
    ? {accept:checkTips,scale:2**39/unit} : undefined
  if (!changed) return check?{inputs,check}:null
  function split({ring,xy,nodes}) {
    if (!nodes) return ring
    const coords=ring.getCoordinates(),out=[coords[0]]
    for (let k=2;k<xy.length;k+=2) {
      const list=nodes.get(k)
      if (list) {
        const axis=xy[k]===xy[k-2]?1:0,sign=Math.sign(xy[k+axis]-xy[k+axis-2])
        list.sort((a,b)=>sign*(axis?a.y-b.y:a.x-b.x))
        for (const [j,p] of list.entries()) {
          if (j && list[j-1].x===p.x && list[j-1].y===p.y) continue
          out.push(new api.jts.geom.Coordinate(p.x*unit,p.y*unit))
        }
      }
      out.push(coords[k/2])
    }
    return ring.getFactory().createLinearRing(out)
  }
  const noded=groups.map((parts,i)=>{
    const g=inputs[i],factory=g.getFactory()
    const polys=parts.map(({p,rings})=>{
      if (!rings.some(r=>r.nodes)) return p
      const [shell,...holes]=rings.map(split)
      return factory.createPolygon(shell,holes)
    })
    if (polys.every((p,j)=>p===parts[j].p)) return g
    return g instanceof api.jts.geom.Polygon?polys[0]:factory.createMultiPolygon(polys)
  })
  if (noded.every((g,i)=>g===inputs[i] || g.isValid()))
    return {inputs:noded,cutScale:constructed?2**38/unit:undefined,check}
}
