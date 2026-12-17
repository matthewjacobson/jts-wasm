// Evaluate a bounded truth table in one arrangement. Decline unsupported inputs
// before constructing an output and keep the general two-cut path intact.
function smallRestore(api,inputs,ox,oy,grid,scale,bits,trial) {
  const {Polygon}=api.jts.geom
  for (const g of inputs) if (g.getNumPoints()>120 || g.isEmpty()) return
  // The caller has validated the polygonal sources. Preserve ring
  // boundaries and roles even if the input windings are inconsistent.
  const coords=[]
  for (let i=0;i<inputs.length;i++) {
    const g=inputs[i],single=g instanceof Polygon
    const count=single?1:g.getNumGeometries()
    if (count>10) return
    for (let k=0;k<count;k++) {
      const p=single?g:g.getGeometryN(k)
      if (!single && p.isEmpty()) continue
      const holes=p.getNumInteriorRing()
      for (let j=-1;j<holes;j++) {
        const r=holes===0?p:j<0?p.getExteriorRing():p.getInteriorRingN(j)
        coords.push({xy:r.toFloat64Array('XYZM'),bit:1<<i,hole:j>=0})
      }
    }
  }
  // Map an explicit decimal precision model to local integer indices.
  // Only accept a reversible representation of the snapped snapshots.
  const decimal=grid && Math.abs(scale)!==2**Math.floor(Math.log2(Math.abs(scale)))
  let sx,sy,rate,magnitude=0,plan=trial?.plan
  const extended=trial?.extended,width=scale<0?-scale:0
  let rejected=false
  // Reconstruct from one exact integer sum. A negative model specifies
  // a cell width directly, so avoid rounding its reciprocal twice.
  function world(i) {
    const v=width?i*width:i/rate
    // Even a safe integer index can have a cell narrower than one ULP.
    // In the last binade require distinct neighboring doubles as well.
    if (!Number.isSafeInteger(i) || !Number.isFinite(v) ||
        (Math.abs(i)>=2**52 && 2**(Math.floor(Math.log2(Math.abs(v)))-52)>=(width||1/rate)) ||
        Math.round(width?v/width:v*rate)!==i || grid.makePrecise(v)!==v) rejected=true
    return v
  }
  if (extended) {
    rate=width?1/width:scale
    sx=plan.sx*trial.factor
    sy=plan.sy*trial.factor
    for (const [index,{xy}] of coords.entries()) for (let k=0;k<xy.length;k+=4) {
      for (let j=0;j<2;j++) {
        const local=plan.coords[index].xy[k+j]*trial.factor
        if (world((j?sy:sx)+local)!==xy[k+j] || rejected) return
        xy[k+j]=local
      }
    }
    // Reconstruct the residual of the rounded product without subtracting
    // two rounded world coordinates. Dekker's split uses 2^27 + 1.
    // A nonfinite residual will fail the boundary test below.
    function offset(i) {
      const v=width?i*width:i/rate,a=width?i:v,b=width||rate,c=width?v:i
      const x=a*134217729,y=b*134217729,h=x-(x-a),k=y-(y-b)
      const error=(((h*k-c)+h*(b-k))+(a-h)*k)+(a-h)*(b-k)
      return width?-error/width:error
    }
    // Keep each shared junction within one cell after conversion.
    // For unshared turns a second attempt can match the adjacent edges.
    const repeats=new Set(),points=new Set()
    if (extended===2) for (const p of plan.groups.flat(2)) {
      if (points.has(p)) repeats.add(p)
      points.add(p)
    }
    trial.fits=(p,i,j)=>extended===2 && !repeats.has(p) || Math.abs(i-p.u*trial.factor+offset(sx+i))<=1 &&
      Math.abs(j-p.v*trial.factor+offset(sy+j))<=1
    trial.offset=offset
    ox=oy=0
    scale=1
  } else if (decimal) {
    rate=scale<0?1/(-scale):scale
    sx=Math.round(ox*rate)
    sy=Math.round(oy*rate)
    for (const [index,{xy}] of coords.entries()) for (let k=0;k<xy.length;k+=4) {
      for (let j=0;j<2;j++) {
        const v=xy[k+j],i=Math.round(v*rate)
        if (!(Math.abs(i)<2**50)) {
          if (plan && Number.isSafeInteger(i)) trial.range=Math.abs(i)<2**52?1:2
          return
        }
        if (grid.makePrecise(i/rate)!==v) return
        if (trial?.output && trial.tolerance!==undefined) magnitude=Math.max(magnitude,Math.abs(i))
        xy[k+j]=i-(j?sy:sx)
        if (plan && xy[k+j]!==plan.coords[index].xy[k+j]*trial.factor) plan=undefined
      }
    }
    ox=oy=0
    scale=1
  }
  let extent=0
  for (const {xy:a} of coords) for (let i=0;i<a.length;i+=4) {
    if (!Number.isNaN(a[i+2]) || !Number.isNaN(a[i+3])) return
    extent=Math.max(extent,Math.abs(a[i]-ox),Math.abs(a[i+1]-oy))
  }
  // Decimal coordinates are indices on the candidate grid. Normalize
  // back to the original lattice for noding, even on finer attempts.
  // Keep the projected integer cross products inside the exact bound.
  if (decimal && trial?.factor && extent>2**21) return
  // Do not spend the two optional area probes outside this same bound.
  // This only limits extra probes. Each candidate still checks its inputs.
  if (decimal && trial?.tolerance!==undefined) {
    trial.areaLimit=trial.limit
    // At large offsets the absolute index can run out of bits first.
    // Only redirect probes for output scoring. Keep legacy schedules.
    while (trial.areaLimit && (extent*2**trial.areaLimit>2**21 ||
        magnitude*2**trial.areaLimit>=2**50)) trial.areaLimit--
  }
  const unit=decimal?(trial?.factor??1):2**(Math.floor(Math.log2(extent))-8)
  if (!(unit>=2**-420 && unit<=2**420)) return
  // The snapped inputs and expression stay fixed across refinements.
  // Reuse only identical normalized coordinates. The solver edits ring
  // arrays and move flags, so each attempt needs fresh search state.
  const data=plan??arrange(coords,ox,oy,unit,inputs.length,bits,trial?.limit || trial?.factor)
  if (!data) return
  const {vertices,originalCount,short,shells,holes}=data
  const factory=inputs[0].getFactory()
  if (!shells.length) return factory.createPolygon()
  if (trial?.limit) {
    trial.plan=data
    data.sx=sx
    data.sy=sy
  }
  if (plan) for (const p of vertices) p.locked=p.tried=p.excluded=p.fixed=0
  let groups=data.groups
  const ulp=v=>2**(Math.floor(Math.log2(Math.abs(v)))-52)
  const step=grid?(scale<0?-scale:1/scale):Math.max(ulp(ox),ulp(oy))
  // A refined binary grid must still have a distinct double at every
  // grid index across the envelope. Decimal indices are bounded above.
  if (trial?.factor && !decimal && (Math.max(Math.abs(ox),Math.abs(oy))+extent)/step>=2**50) return
  let coarse=step>unit/8192
  if (coarse) {
    if (step!==2**Math.floor(Math.log2(step)) || (step>unit && !trial) ||
        !Number.isSafeInteger(ox/step)||!Number.isSafeInteger(oy/step)) return
    if (!grid && (ulp(ox)!==step||ulp(oy)!==step ||
        vertices.some(p=>ulp(p.u*unit+ox)!==step||ulp(p.v*unit+oy)!==step))) return
    // Rounding an unnecessary subdivision bends a straight edge. Try
    // the reduced rings first, retaining the full set for tight gaps.
    const reduced=groups.map(group=>group.map(loop=>loop.filter(p=>!p.line)))
    const factor=unit/step,joint=!!grid && (inputs.length===4 || !!trial?.factor)
    // Start with the strict projection for every arity. Only a failed
    // projection or an omitted cycle can trigger a finer joint search.
    if (trial) {
      trial.retry=true
      trial.data=data
      if (trial.limit) trial.baseFactor=factor
    }
    // Axis-aligned subdivisions often need no rounding at all.
    if (short && vertices.every(p=>Number.isInteger(p.u*factor)&&Number.isInteger(p.v*factor))) {
      groups=reduced
      coarse=false
    } else if (projectCycles(reduced,factor,originalCount,{joint,trial})) groups=reduced
    else {
      if (!vertices.some(p=>p.line)) return
      for (const p of vertices) p.fixed=false
      if (trial) groups=groups.map(group=>group.map(loop=>loop.slice()))
      if (!projectCycles(groups,factor,originalCount,{joint,trial,phase:2})) return
    }
  } else if (grid) return
  const floating=!short && !coarse && !grid
  // Even valid polygons can gain a point contact when a distinct
  // rounded vertex lands inside a segment. Screen for these as well
  // as vertex collisions. Endpoints shared by identity are intentional.
  function collision() {
    const loops=groups.flat(),points=loops.flat()
    for (const p of points) {
      p.wx=ox+p.u*unit
      p.wy=oy+p.v*unit
    }
    for (const loop of loops) {
      let a=loop.at(-1)
      for (const b of loop) {
        if (a.wx===b.wx && a.wy===b.wy) return true
        const lo=Math.min(a.wx,b.wx),hi=Math.max(a.wx,b.wx)
        const bot=Math.min(a.wy,b.wy),top=Math.max(a.wy,b.wy)
        for (const p of points) {
          if (p===a||p===b||p.wx<lo||p.wx>hi||p.wy<bot||p.wy>top) continue
          const l=(b.wx-a.wx)*(p.wy-a.wy),r=(b.wy-a.wy)*(p.wx-a.wx)
          if (Math.abs(l-r)<=8*Number.EPSILON*(Math.abs(l)+Math.abs(r))) return true
        }
        a=b
      }
    }
  }
  function flat(loop) {
    const data=new Float64Array((loop.length+1)*2)
    let j=0
    for (const p of loop) {
      const x=ox+(coarse?p.i*step:p.u*unit),y=oy+(coarse?p.j*step:p.v*unit)
      data[j++]=extended?world(sx+x):decimal?grid.makePrecise((sx+x)/rate):x
      data[j++]=extended?world(sy+y):decimal?grid.makePrecise((sy+y)/rate):y
    }
    data[j++]=data[0]
    data[j]=data[1]
    return data
  }
  function materialize() {
    const polys=groups.map(([shell,...inner])=>factory.createPolygonFlat(flat(shell),inner.map(flat)))
    const result=polys.length===1?polys[0]:factory.createMultiPolygon(polys)
    if (!rejected && result.isValid()) return result
    if (!rejected && extended) trial.invalid=true
  }
  const result=!(floating && collision()) && materialize()
  if (extended && coarse && result && !coversBoundary(data.groups,groups,unit,sx,sy,trial.offset)) return
  if (result && trial?.retry && groups.length===shells.length) {
    trial.retry=false
    if (trial.factor) {
      // Use local double areas so world-coordinate offsets do not
      // affect selection. Relative error compares different lattices.
      let area=0
      for (const group of groups) for (const loop of group) {
        let a=loop.at(-1)
        for (const b of loop) {
          area+=a.i*b.j-a.j*b.i
          a=b
        }
      }
      // Hole cycles run clockwise. Subtract their area on both sides.
      const target=shells.concat(holes).reduce((sum,r)=>sum+r.area,0)*(unit/step)**2
      trial.loss=coarse?Math.abs(area-target)/target:0
      // The actual exported doubles may enclose a different area. Scale
      // their measured area back to twice the area in candidate cells.
      // Retain the grid score if the world measurement is out of range.
      if (trial.output && decimal) {
        trial.gridLoss=trial.loss
        const world=result.getArea()
        if (world>=2**-1022 && Number.isFinite(world))
          trial.loss=Math.abs(world*rate*rate*2-target)/target
      }
    }
  }
  // Coarse binary cells larger than the normalization unit normally
  // use the split path. Probe for obstructions without replacing its
  // successful strict output by a different same-grid assignment.
  if (step>unit && trial && !trial.factor) {
    if (trial.limit && trial.retry===false) trial.probe=result
    return
  }
  if (result) return result
  if (!floating) return
  // A fine local gap can vanish at a large offset. Normalize each axis
  // by its own world spacing and retry using exact integer predicates.
  const sxStep=ulp(ox),syStep=ulp(oy)
  if (!sxStep||!syStep) return
  for (const p of vertices) {
    if (ulp(ox+p.u*unit)!==sxStep || ulp(oy+p.v*unit)!==syStep) return
    p.u*=unit/sxStep
    p.v*=unit/syStep
    if (!(Math.abs(p.u)<2**52&&Math.abs(p.v)<2**52)) return
  }
  if (!projectCycles(groups,1,originalCount,{fine:true})) return
  for (const p of vertices) if (p.i!==undefined) {
    p.u=p.i*(sxStep/unit)
    p.v=p.j*(syStep/unit)
  }
  return materialize()
}

function arrange(coords,ox,oy,unit,count,bits,adaptive) {
  const short=shortNodes(coords,ox,oy,unit)
  // Six two-polygon sources with a hole in each can use 120 points
  // including closure. Preserve the original limit for strict output.
  const nodes=short??wideNodes(coords,ox,oy,unit,adaptive)
  if (!nodes) return
  const {rings,vertices,originalCount}=nodes
  const low=bits===undefined?0xa2:Number(bits&0xffffffffn)
  const high=count===6?Number(bits>>32n):0
  // Merge coincident intervals by their two vertex IDs. Each input
  // contributes a winding label to the incident face on its inside.
  const arcs=new Map()
  for (const ring of rings) for (const edge of ring) {
    const pts=edge.points
    if (!short && pts.length>2) {
      const k=edge.dx?'x':'y',sign=(edge.dx||edge.dy)>0n?1:-1
      pts.sort((a,b)=>sign*Number(a[k]*b.d-b[k]*a.d))
    } else if (pts.length>2) pts.sort((a,b)=>(a.u-b.u)*edge.dx+(a.v-b.v)*edge.dy)
    let p=pts[0]
    for (let k=1;k<pts.length;k++) {
      const q=pts[k]
      if (p===q) continue
      const key=Math.min(p.id,q.id)*vertices.length+Math.max(p.id,q.id)
      let arc=arcs.get(key)
      if (!arc) arcs.set(key,arc={p,q,edge,left:0,right:0})
      if ((arc.p===p)===ring.insideLeft) arc.left|=ring.bit
      else arc.right|=ring.bit
      p=q
    }
  }
  let junctions=0
  for (const {p,q,edge,left,right} of arcs.values()) {
    const mask=short?shortMask(rings,p,q,left|right):wideMask(rings,p,q,left|right)
    const l=mask|left,r=mask|right
    const takeLeft=((l<32?low:high)>>>l)&1,takeRight=((r<32?low:high)>>>r)&1
    if (takeLeft!==takeRight) {
      if ((takeLeft?p:q).next.push(takeLeft?q:p)===2) junctions++
      // Mark a subdivision only if every selected incident arc comes
      // from the same original segment. A junction always has a turn.
      if (p.id>=originalCount) p.line=p.line===undefined||p.line===edge?edge:null
      if (q.id>=originalCount) q.line=q.line===undefined||q.line===edge?edge:null
    }
  }
  const shells=[],holes=[]
  // A closed walk may revisit a point contact. Extract each simple
  // cycle separately. Bail out on an open walk or ambiguous orientation.
  for (const start of vertices) while (start.next.length) {
    let p=start
    const path=[]
    while (p) {
      if (p.at>=0) {
        const cycle=path.splice(p.at)
        if (cycle.length<3) return
        let area=0,sum=0,last=p
        for (const v of cycle) {
          v.at=-1
          const a=(last.u-p.u)*(v.v-p.v),b=(last.v-p.v)*(v.u-p.u)
          area+=a-b
          sum+=Math.abs(a)+Math.abs(b)
          last=v
        }
        if (Math.abs(area)<=1e-12*sum) return
        cycle.area=area
        if (area>0) shells.push(cycle)
        else holes.push(cycle)
        if (!path.length) break
      }
      // Keep the interior on the left at a junction. Arbitrary pairing
      // can form a hole touching its shell twice, disconnecting the interior.
      if (junctions>1 && path.length && p.next.length>1) {
        const angle=q=>Math.atan2(q.v-p.v,q.u-p.u)
        const back=angle(path.at(-1)),turn=q=>(back-angle(q)+2*Math.PI)%(2*Math.PI)
        p.next.sort((b,c)=>turn(c)-turn(b))
      }
      p.at=path.length
      path.push(p)
      p=p.next.pop()
      if (!p) return
    }
  }
  if (!shells.length && holes.length) return
  const groups=shells.map(shell=>[shell])
  for (const hole of holes) {
    if (shells.length===1) groups[0].push(hole)
    else {
      const p=hole.find(v=>!shells.some(r=>r.includes(v)))
      if (!p) return
      const owners=groups.filter(([shell])=>{
        let inside=false,a=shell.at(-1)
        for (const b of shell) {
          if ((a.v>p.v)!==(b.v>p.v) && p.u<a.u+(p.v-a.v)*(b.u-a.u)/(b.v-a.v)) inside=!inside
          a=b
        }
        return inside
      })
      // An island inside a hole can itself have holes.
      if (!owners.length) return
      owners.reduce((a,b)=>a[0].area<b[0].area?a:b).push(hole)
    }
  }
  return {coords,vertices,originalCount,short:!!short,shells,holes,groups}
}

// Check the reconstructed boundary in both directions in local cells.
// If both endpoints fit one segment expanded by a one-cell square, the
// entire edge fits by convexity. Split ambiguous spans, declining on a
// near miss or an exhausted depth budget.
function coversBoundary(original,projected,unit,sx,sy,offset) {
  function edges(groups,point) {
    const out=[]
    for (const loop of groups.flat()) {
      let a=point(loop.at(-1))
      for (const p of loop) {
        const b=point(p)
        out.push([a,b])
        a=b
      }
    }
    return out
  }
  const before=edges(original,p=>[p.u*unit,p.v*unit])
  const after=edges(projected,p=>[p.i+offset(sx+p.i),p.j+offset(sy+p.j)])
  function near([x,y],[[a,b],[c,d]]) {
    return x>=Math.min(a,c)-1 && x<=Math.max(a,c)+1 && y>=Math.min(b,d)-1 && y<=Math.max(b,d)+1 &&
      Math.abs((x-a)*(d-b)-(y-b)*(c-a))<=Math.abs(c-a)+Math.abs(d-b)
  }
  function fits(a,b,other,depth) {
    let left=false,right=false
    for (const e of other) {
      const x=near(a,e),y=near(b,e)
      if (x && y) return true
      left||=x
      right||=y
    }
    if (!left || !right || !depth) return false
    const m=[(a[0]+b[0])/2,(a[1]+b[1])/2]
    return fits(a,m,other,depth-1) && fits(m,b,other,depth-1)
  }
  return before.every(([a,b])=>fits(a,b,after,16)) && after.every(([a,b])=>fits(a,b,before,16))
}

// All uses of a shared vertex refer to one grid assignment. Limit each
// movement to one cell per axis. Orientation signs use exact integers.
function projectCycles(groups,factor,originalCount,{refine=false,fine=false,joint=false,merged,protect=false,bend,corner=false,recover=true,trial,phase=1,proof,fits=trial?.fits,turns=trial?.turns}={}) {
  const edges=[],cycles=[]
  const outside=(p,i,j)=>(fits && !fits(p,i,j)) ||
    merged?.get(p)?.some(q=>Math.abs(q.u*factor-i)>1||Math.abs(q.v*factor-j)>1 || fits && !fits(q,i,j))
  for (const group of groups) for (const [k,loop] of group.entries()) {
    cycles.push({loop,shell:k===0})
    let a=loop.at(-1)
    for (const b of loop) {
      b.i=Math.round(b.u*factor)
      b.j=Math.round(b.v*factor)
      edges.push([a,b])
      a=b
    }
  }
  // |ordinate| <= 2^22. Even summing 240 signed cross products
  // of magnitude at most 2^45 stays within exact integer range.
  if (edges.length>240) return false
  // Each distinct vertex on an occupied site costs at least one move
  // beyond the first. Count a shared junction only once. Larger rings
  // on the initial grid get at most eight moves, even with relaxation.
  if (trial?.limit && !joint && edges.length>48) {
    const sites=new Set(),seen=new Set()
    for (const [p] of edges) {
      if (seen.has(p)) continue
      seen.add(p)
      // Both signed ordinates are bounded by 2^22 on this path.
      sites.add(p.i*2**24+p.j)
      if (seen.size-sites.size>8) return false
    }
  }
  function side(a,b,c) {
    if (fine) return Number(BigInt(b.i-a.i)*BigInt(c.j-a.j)-BigInt(b.j-a.j)*BigInt(c.i-a.i))
    return (b.i-a.i)*(c.j-a.j)-(b.j-a.j)*(c.i-a.i)
  }
  function crosses(a,b,c,d) {
    return side(a,b,c)*side(a,b,d)<=0 && side(c,d,a)*side(c,d,b)<=0
  }
  // A trial move can also separate collinear segments. Check their
  // extents again before using the orientation tests to reject a move.
  function stillCrosses([a,b,c,d]) {
    return Math.max(a.i,b.i)>=Math.min(c.i,d.i) && Math.max(c.i,d.i)>=Math.min(a.i,b.i) &&
      Math.max(a.j,b.j)>=Math.min(c.j,d.j) && Math.max(c.j,d.j)>=Math.min(a.j,b.j) &&
      crosses(a,b,c,d)
  }
  // Store conservative neighbors on the unchanged arrangement only.
  // All trial positions are within a cell of their unrounded endpoint.
  // A separated pair remains separated at every finer level.
  let neighbors
  if (trial && edges.length>48) {
    const data=trial.data.neighbors??=[]
    neighbors=data[phase]
    if (!neighbors || factor<neighbors.factor) {
      neighbors=data[phase]=[]
      neighbors.factor=factor
    }
  }
  function nearby(k,a,b) {
    const list=neighbors[k]=[],pad=2/neighbors.factor
    const lo=Math.min(a.u,b.u)-pad,hi=Math.max(a.u,b.u)+pad
    const bot=Math.min(a.v,b.v)-pad,top=Math.max(a.v,b.v)+pad
    for (let j=0;j<k;j++) {
      const c=edges[j][0],d=edges[j][1]
      if (c.u<lo&&d.u<lo||c.u>hi&&d.u>hi||c.v<bot&&d.v<bot||c.v>top&&d.v>top) continue
      list.push(j)
    }
    return list
  }
  let row,crossing
  function conflict(moved,limit=0) {
    crossing=false
    const start=moved?moved.first:0
    for (row=start;row<edges.length;row++) {
      const k=row
      const a=edges[k][0],b=edges[k][1]
      if (a.i===b.i&&a.j===b.j) return [a,b]
      const lo=Math.min(a.i,b.i),hi=Math.max(a.i,b.i),bot=Math.min(a.j,b.j),top=Math.max(a.j,b.j)
      // Before the parent's first conflict only pairs incident on
      // the moved vertex can have changed. Preserve the scan order.
      const only=k<limit && a!==moved && b!==moved
      const list=!only && moved && neighbors && k>12 && (neighbors[k]??nearby(k,a,b))
      let index=0,j=only?start:list?list[0]:0
      while (j<k) {
        const c=edges[j][0],d=edges[j][1]
        if (only) j=c===moved?nextA[j]:nextB[j]
        else j=list?list[++index]:j+1
        if (c.i<lo&&d.i<lo||c.i>hi&&d.i>hi||c.j<bot&&d.j<bot||c.j>top&&d.j>top) continue
        // Moving the other ends cannot separate two coincident nodes.
        if (joint) {
          if (a!==c&&a.i===c.i&&a.j===c.j) return [a,c]
          if (a!==d&&a.i===d.i&&a.j===d.j) return [a,d]
          if (b!==c&&b.i===c.i&&b.j===c.j) return [b,c]
          if (b!==d&&b.i===d.i&&b.j===d.j) return [b,d]
        }
        if (a===c||a===d||b===c||b===d) {
          const v=a===c||a===d?a:b,w=v===a?b:a,z=v===c?d:c
          if (!side(v,w,z) && (w.i-v.i)*(z.i-v.i)+(w.j-v.j)*(z.j-v.j)>0) return [v,w,z]
        } else if (crosses(a,b,c,d)) {
          crossing=true
          return [a,b,c,d]
        }
      }
    }
    // At a shared node two individually simple rings can still cross.
    // Test whether the incoming and outgoing rays of one separate those
    // of the other. Collinear rays in the same direction already conflict.
    // Read the current loops since area corrections can insert supports.
    if (turns && cycles.length>1) {
      const seen=new Map()
      for (const {loop} of cycles) for (let k=0;k<loop.length;k++) {
        const p=loop[k],a=loop.at(k-1),b=loop[(k+1)%loop.length]
        const prior=seen.get(p)??[]
        for (const [c,d] of prior) {
          const between=q=>side(p,a,b)>0 ? side(p,a,q)>0 && side(p,q,b)>0 :
            side(p,a,q)>0 || side(p,q,b)>0
          if (between(c)!==between(d)) return [p,a,b,c,d]
        }
        prior.push([a,b])
        seen.set(p,prior)
      }
    }
    if (bend) {
      // The chord intersects the one-cell square around p iff the
      // projections overlap on X, Y and the segment normal.
      const {a,b,p}=bend,x=p.u*factor,y=p.v*factor
      if (x<Math.min(a.i,b.i)-1||x>Math.max(a.i,b.i)+1||
          y<Math.min(a.j,b.j)-1||y>Math.max(a.j,b.j)+1||
          Math.abs((x-a.i)*(b.j-a.j)-(y-a.j)*(b.i-a.i))>Math.abs(b.i-a.i)+Math.abs(b.j-a.j))
        return [a,b]
    }
    for (const {loop,shell} of cycles) {
      let area=fine?0n:0,a=loop.at(-1)
      for (const b of loop) {
        area+=fine?BigInt(a.i)*BigInt(b.j)-BigInt(a.j)*BigInt(b.i):a.i*b.j-a.j*b.i
        a=b
      }
      if (!area || (area>0)!==shell) return loop
    }
    // A tiny component can move inside a neighbor without crossing
    // any edge. At a shared corner, test a different vertex so that
    // the point contact itself cannot mask a nested shell.
    if ((joint||relax) && groups.length>1) for (const [shell] of groups) {
      const anchor=shell.find(v=>v.id<originalCount)
      for (const group of groups) {
        if (group[0]===shell) continue
        const separate=v=>!group.some(r=>r.includes(v))
        const p=anchor && separate(anchor)?anchor:joint?shell.find(separate):null
        if (!p) continue
        let inside=false
        for (const loop of group) {
          let a=loop.at(-1)
          for (const b of loop) {
            if ((a.j>p.j)!==(b.j>p.j) && (side(a,b,p)>0)===(b.j>a.j)) inside=!inside
            a=b
          }
        }
        // Each endpoint can move by at most two cells between
        // assignments. Only nearby edges can sweep across p.
        if (inside) return [p,...group.flatMap(loop=>loop.filter((v,k)=>{
          const near=q=>Math.max(Math.min(v.i,q.i)-p.i,p.i-Math.max(v.i,q.i),
            Math.min(v.j,q.j)-p.j,p.j-Math.max(v.j,q.j))<=2
          return near(loop.at(k-1))||near(loop[(k+1)%loop.length])
        }))]
      }
    }
  }
  // Try the nearest assignments briefly before collapsing short runs.
  // Only rings eligible for that retry get a shorter first pass.
  let budget=bend?128:refine?384:joint && edges.length<=48?8:96,relax=false,canRelax=false
  // Every earlier edge pair was clear before the move. Recheck
  // from the first edge that can possibly have changed.
  // Link incident edges in scan order. Each vertex starts a ring edge,
  // so resetting the first endpoints covers both ends on every retry.
  const nextA=[],nextB=[]
  for(const [a] of edges) a.first=edges.length
  for (let k=edges.length-1;k>=0;k--) {
    const edge=edges[k],a=edge[0],b=edge[1]
    nextA[k]=a.first
    nextB[k]=b.first
    a.first=b.first=k
  }
  // Return -1 on success. On failure return the set of locked choices
  // needed to explain it. An unrelated choice cannot repair this conflict.
  function solve(depth,moved,limit) {
    budget--
    // Edits such as supports and bends change the edge sequence.
    // Build a private list only once the branch is four moves deep.
    if (!neighbors && refine && depth===4 && edges.length>48) {
      neighbors=[]
      neighbors.factor=factor
    }
    const points=conflict(moved,limit),stop=row
    if (proof && stop>proof.last) proof.last=stop
    if (!points) return -1
    const bit=1<<depth
    // The depth cap alone proves nothing about a particular assignment.
    if (depth>=(joint?16:refine||relax?8:6)) return bit-1
    let blockers=0
    const choices=[]
    for (const p of points) {
      if (p.locked) { blockers|=p.locked; continue }
      if (p.fixed) continue
      const u=p.u*factor,v=p.v*factor
      // Added support points have no source ID. Like intersections,
      // they can slide one step along an aligned grid line.
      const movable=p.id>=originalCount || (joint && p.id===undefined)
      const extra=movable && Number.isInteger(u)!==Number.isInteger(v)
      if (extra) canRelax=true
      const free=relax && extra
      const dx=free && Number.isInteger(u)?1:0,dy=free && Number.isInteger(v)?1:0
      for (let i=Math.floor(u)-dx;i<=Math.ceil(u)+dx;i++) for (let j=Math.floor(v)-dy;j<=Math.ceil(v)+dy;j++) {
        if ((i===p.i && j===p.j)||outside(p,i,j)) continue
        // A failed assignment of the same point in another order
        // cannot fix this branch. Positions lie in a 3 by 3 window.
        const pos=1<<((i-p.i+1)*3+j-p.j+1)
        if (p.tried&pos) { blockers|=p.excluded; continue }
        choices.push({p,i,j,pos,cost:(i-u)**2+(j-v)**2-(p.i-u)**2-(p.j-v)**2})
      }
    }
    // If all legal moves affect just one of the four endpoints, a
    // crossing that survives that move cannot be fixed deeper down.
    // Keep the short initial pass and its retry order unchanged.
    const last=refine && crossing && choices.length && choices.every(c=>c.p===choices[0].p)
    choices.sort((a,b)=>a.cost-b.cost)
    let tried=0
    for (const {p,i,j,pos} of choices) {
      if (budget<=0) { blockers=bit-1; break }
      const x=p.i,y=p.j
      p.locked=bit
      p.i=i
      p.j=j
      let failed
      if (last && stillCrosses(points)) {
        // Count the rejected move against the same retry budget.
        budget--
        failed=bit
      } else failed=solve(depth+1,p,stop)
      if (failed<0) return -1
      p.i=x
      p.j=y
      p.locked=0
      if (!(failed&bit)) { blockers=failed; break }
      blockers|=failed^bit
      p.tried|=pos
      p.excluded|=bit
      tried++
    }
    // Discard exclusions made at this depth only. An ancestor may
    // still have ruled out a different position for the same point.
    for (let k=0;k<tried;k++) {
      const {p,pos}=choices[k]
      p.tried&=~pos
      p.excluded&=~bit
    }
    return blockers
  }
  // After a merge the visible chord may cut across several source
  // segments. Interpolate on the segment that actually joins the runs.
  function supportEdge(a,b) {
    if (!merged || !(merged.has(a)||merged.has(b))) return [a,b]
    if (a.to) return [a,a.to]
    if (b.from) return [b.from,b]
    return merged.edges.find(([x,y])=>(x===a||merged.get(a)?.includes(x)) &&
      (y===b||merged.get(b)?.includes(y)))??[a,b]
  }
  // Keep junctions and retained vertices fixed and stay inside the
  // bracketing cells. Signed double areas include negative hole areas.
  function balanceArea() {
    let error=0
    for (const cycle of cycles) {
      let delta=0,a=cycle.loop.at(-1)
      for (const b of cycle.loop) {
        delta+=a.i*b.j-a.j*b.i-(refine?0:(a.u*b.v-a.v*b.u)*factor*factor)
        a=b
      }
      if (refine) delta-=cycle.loop.target
      cycle.delta=delta
      error+=delta
    }
    if (Math.abs(error)<=0.5) return
    const moves=[]
    // Reserve denser sampling for retries with both collapsed vertices
    // and added supports. The usual projection still tries seven sites.
    const step=merged && edges.some(([v])=>v.from)?1/32:1/8
    const shifted=p=>p.i!==Math.round(p.u*factor)||p.j!==Math.round(p.v*factor)
    for (const {loop,delta} of cycles) {
      if (delta*error<=0) continue
      for (let k=0;k<loop.length;k++) {
        const p=loop[k],a=loop.at(k-1)
        // On a long edge a one-step repair can displace a large area.
        // Try a single nearest-grid support along the original segment.
        if (!bend && !corner && (refine||joint) && (shifted(a)||shifted(p)) && Math.max(Math.abs(a.i-p.i),Math.abs(a.j-p.j))>=8) {
          const [from,to]=supportEdge(a,p)
          for (let t=step;t<1;t+=step) {
            const i=Math.round((from.u+t*(to.u-from.u))*factor),j=Math.round((from.v+t*(to.v-from.v))*factor)
            const change=side(a,{i,j},p),loss=Math.abs(error+change)
            if (loss<Math.abs(error) && Math.abs(delta+change)<Math.abs(delta))
              moves.push({loop,k,i,j,loss,cost:3})
          }
        }
        if (p.fixed || p.id<originalCount || cycles.some(c=>c.loop!==loop && c.loop.includes(p))) continue
        const b=loop[(k+1)%loop.length]
        const x=p.u*factor,y=p.v*factor
        for (let i=Math.floor(x);i<=Math.ceil(x);i++) for (let j=Math.floor(y);j<=Math.ceil(y);j++) {
          if (outside(p,i,j)) continue
          // Only the two edges incident on p contribute to this change.
          const change=(i-p.i)*(b.j-a.j)+(j-p.j)*(a.i-b.i)
          const loss=Math.abs(error+change)
          if (loss<Math.abs(error) && Math.abs(delta+change)<Math.abs(delta))
            moves.push({p,i,j,loss,cost:(x-i)**2+(y-j)**2})
        }
      }
    }
    moves.sort((a,b)=>a.loss-b.loss||a.cost-b.cost)
    for (let k=0;k<Math.min(4,moves.length);k++) {
      const {p,i,j,loop,k:index}=moves[k]
      if (loop) {
        const a=loop.at(index-1),b=loop[index],v={i,j}
        const edge=edges.find(e=>e[0]===a&&e[1]===b)
        edge[1]=v
        edges.push([v,b])
        loop.splice(index,0,v)
        if (!conflict()) return
        loop.splice(index,1)
        edges.pop()
        edge[1]=b
        continue
      }
      const x=p.i,y=p.j
      p.i=i
      p.j=j
      if (!conflict()) return
      p.i=x
      p.j=y
    }
  }
  // On the same grid the ordinary pass already tried the identical
  // nearest assignments. Reduced and full rings have separate bits.
  if (!protect && !(trial?.extend & phase) && solve(0)<0) {
    if (!fine) balanceArea()
    return true
  }
  if (joint && refine && !bend && !corner && budget<=0 && cycles.length===groups.length) {
    // A thin ring of movable intersections can fold across its own
    // longest edge. Seed a bounded retry half a cell outwards, keeping
    // the same floor/ceil choices and the original area target.
    let pushed=false
    for (const {loop} of cycles) {
      if (loop.length<8 || loop.some(p=>p.fixed || p.id<originalCount || merged?.has(p))) continue
      for (let k=0;k<loop.length;k++) {
        const a=loop.at(k-1),p=loop[k],b=loop[(k+1)%loop.length]
        const dx=b.u-a.u,dy=b.v-a.v,n=2*Math.hypot(dx,dy)
        if (!n) continue
        const x=p.u*factor,y=p.v*factor
        if (!Number.isInteger(x)) p.i=Math.round(x+dy/n)
        if (!Number.isInteger(y)) p.j=Math.round(y-dx/n)
        pushed=true
      }
    }
    if (pushed) {
      budget=96
      if (solve(0)<0) { balanceArea(); return true }
      for (const [a] of edges) {
        a.i=Math.round(a.u*factor)
        a.j=Math.round(a.v*factor)
      }
    }
  }

  // Only this branch differs on the wider pass. Remember which
  // grids actually reached it after failing the nearest search.
  if (trial?.factor && edges.length>48 && edges.length<=96) trial.wider|=phase
  if (fine || refine || edges.length>(trial?.extend?96:48)) {
    // A final attempt can offset an off-grid intersection parallel to a
    // grid line by one step. Never move source or fully aligned points.
    // Without a partly aligned crossing the same tree would repeat.
    if (!canRelax) return false
    relax=true
    budget=bend?128:384
    if (solve(0)>=0) return false
    if (!fine) balanceArea()
    return true
  }

  if (recover && joint && !protect && groups.length>1 && cycles.length===groups.length) {
    // A small triangular lobe with one junction can be trapped between
    // two adjacent fixed corners. Only collapse it if there is no simple
    // positive-area lattice cycle in its entire one-cell neighborhood.
    const pins=edges.map(e=>e[0]).filter(v=>v.id<originalCount && v.u*factor===v.i && v.v*factor===v.j)
    for (const {loop} of cycles) {
      if (loop.length!==3 || loop.some(v=>v.id<originalCount || typeof v.d!=='number')) continue
      const shared=loop.filter(v=>cycles.some(c=>c.loop!==loop && c.loop.includes(v)))
      if (shared.length!==1 || cycles.filter(c=>c.loop.includes(shared[0])).length!==2) continue
      for (const a of pins) for (const b of pins) {
        const dx=b.i-a.i,dy=b.j-a.j
        if (Math.abs(dx)+Math.abs(dy)!==1) continue
        // In coordinates along and across ab, the only possible sites
        // are two rows of three. Both middle sites are occupied. The
        // two diagonals cross, so the remaining sites cannot form a ring.
        if (!loop.every(p=>{
          const x=p.u*factor-a.i,y=p.v*factor-a.j,t=x*dx+y*dy
          return t>0 && t<1 && Math.abs(x*dy-y*dx)<1
        })) continue
        const rest=groups.filter(g=>g[0]!==loop).map(([r])=>[r.slice()])
        if (projectCycles(rest,factor,originalCount,{joint,recover:false})) {
          groups.splice(0,groups.length,...rest)
          return true
        }
        return false
      }
    }
  }

  // Retain each original target before removing any subdivisions.
  for (const {loop} of cycles) {
    let a=loop.at(-1),area=0
    for (const b of loop) {area+=a.u*b.v-a.v*b.u; a=b}
    loop.target=area*factor*factor
  }
  const copy=(source=groups)=>source.map(g=>g.map(loop=>Object.assign(loop.slice(),{target:loop.target})))
  let full,retry=false
  const counts=new Map()
  for (const [a] of edges) counts.set(a,(counts.get(a)??0)+1)
  for (const {loop} of cycles) {
    // Discard a collapsed subdivision only if the remaining vertex
    // occupies the same cell, retaining source corners and junctions.
    for (let k=loop.length-1;k>=0 && loop.length>3;k--) {
      const p=loop[k],a=loop.at(k-1),b=loop[(k+1)%loop.length]
      if (p.id<originalCount || counts.get(p)!==1) continue
      const prev=a.i===p.i&&a.j===p.j,next=b.i===p.i&&b.j===p.j
      const keep=next&&(!prev||b.id<originalCount||b.fixed||counts.get(b)>1)?b:prev?a:null
      if (keep) {
        if (joint) {
          // Keep a retry available when absorbing this vertex would
          // constrain a junction shared with another component.
          if (counts.get(keep)>1) {
            if (protect) continue
            retry=true
          }
          // The survivor must stay within one cell of every subdivision
          // in the run, even after a second merge or an area correction.
          if (!full) {
            full=copy()
            merged=new Map()
            merged.edges=edges
          }
          const run=merged.get(keep)??[]
          run.push(p,...(merged.get(p)??[]))
          merged.set(keep,run)
        } else {
          // Transfer pins along the run, including previously pinned p.
          keep.fixed=true
        }
        loop.splice(k,1)
      }
    }
  }
  const prefix=trial?.extend?{last:-1}:null
  if (projectCycles(groups,factor,originalCount,{fits,turns,refine:true,joint,merged,proof:prefix})) return true
  // Free junctions can use up the budget on a single ambiguous
  // crossing. Retry with the previous nearest-cell pins and short tree.
  if (merged) {
    for (const p of merged.keys()) p.fixed=true
    if (projectCycles(groups,factor,originalCount,{fits,turns,refine:true,merged})) return true
    for (const p of merged.keys()) p.fixed=false
  }
  // Keep an intact copy for the corner retry if the protected search
  // removes subdivisions from its input.
  const corners=retry && !protect?copy(full):full
  if (full && !protect && (projectCycles(full,factor,originalCount,{fits,turns,refine:true,joint}) ||
      (retry && projectCycles(full,factor,originalCount,{fits,turns,joint,protect:true})))) {
    groups.splice(0,groups.length,...full)
    return true
  }
  // A shallow turn can close a gap. Try one chord, pinning its ends
  // to nearest so the skipped point stays within one cell per axis.
  chord: for (const {loop} of cycles) {
    if (loop.length<=3) continue
    for (let k=0;k<loop.length;k++) {
      const p=loop[k],a=loop.at(k-1),b=loop[(k+1)%loop.length]
      if (p.id<originalCount||p.fixed||merged?.has(p)||counts.get(p)>1) continue
      const dx=b.u-a.u,dy=b.v-a.v,t=((p.u-a.u)*dx+(p.v-a.v)*dy)/(dx*dx+dy*dy)
      if (!(t>0&&t<1&&Math.hypot(p.u-a.u-t*dx,p.v-a.v-t*dy)*factor<0.5)) continue
      const left=a.fixed,right=b.fixed
      a.fixed=b.fixed=true
      loop.splice(k,1)
      if (projectCycles(groups,factor,originalCount,{fits,turns,refine:true,joint,merged})) return true
      loop.splice(k,0,p)
      a.fixed=left
      b.fixed=right
      break chord
    }
  }
  // Try supports only where a source corner approaches a fixed edge.
  // Adding vertices on both sides of a pinch can exhaust the search.
  for (const sparse of [true,false]) {
    const trial=copy()
    let added=false
    for (const group of trial) for (const loop of group) {
      for (let k=loop.length-1;k>=0;k--) {
        const a=loop[k],b=loop[(k+1)%loop.length]
        const dx=b.u-a.u,dy=b.v-a.v
        const length=Math.hypot(dx,dy)*factor
        if (length<4 || sparse && (a.id>=originalCount || b.id>=originalCount)) continue
        const sites=[]
        for (const [p] of edges) {
          if (p===a||p===b||sparse && p.id>=originalCount) continue
          const t=((p.u-a.u)*dx+(p.v-a.v)*dy)/(dx*dx+dy*dy)
          if (t<=0||t>=1||Math.hypot(p.u-a.u-t*dx,p.v-a.v-t*dy)*factor>1.6) continue
          const s=Math.min(1-1.5/length,Math.max(1.5/length,t))
          if (!sites.some(v=>Math.abs(s-v)*length<1)) sites.push(s)
        }
        if (!sites.length) continue
        added=true
        // Locate pinches on the projected chord but place supports
        // at the corresponding fractions of the original segment.
        const [from,to]=supportEdge(a,b)
        for (const t of sites.sort((a,b)=>b-a)) loop.splice(k+1,0,{
          u:from.u+t*(to.u-from.u),v:from.v+t*(to.v-from.v),from,to
        })
      }
    }
    if (added && projectCycles(trial,factor,originalCount,{fits,turns,refine:true,joint,merged})) {
      groups.splice(0,groups.length,...trial)
      return true
    }
  }
  if (joint && !protect) {
    // Absorb only unshared intersections within a cell of a source
    // corner. The corner is stationary, even when a whole run maps to it.
    const trial=corners??copy()
    let changed=false
    for (const group of trial) for (const loop of group) {
      for (let k=0;k<loop.length&&loop.length>3;k++) {
        const p=loop[k]
        if (p.id<originalCount||counts.get(p)>1) continue
        if ([loop.at(k-1),loop[(k+1)%loop.length]].some(a=>a.id<originalCount&&
            Math.max(Math.abs(a.u-p.u),Math.abs(a.v-p.v))*factor<1)) {
          loop.splice(k--,1)
          changed=true
        }
      }
    }
    if (changed && projectCycles(trial,factor,originalCount,{fits,turns,refine:true,joint,corner:true})) {
      groups.splice(0,groups.length,...trial)
      return true
    }
    // Slide one unshared turn along its incident edge. Its old site
    // must remain within a cell of the new chord. This can retain a
    // triangle even when two of its vertices round to the same corner.
    let left=12,offset=0
    for (const {loop} of cycles) {
      const start=offset
      offset+=loop.length
      for (let k=0;k<loop.length;k++) {
        const p=loop[k]
        if (p.id<originalCount||counts.get(p)>1||merged?.has(p)||
            Number.isInteger(p.u*factor)&&Number.isInteger(p.v*factor)) continue
        for (const dir of [1,-1]) {
          const a=loop.at((k-dir)%loop.length)
          if (Math.max(Math.abs(p.u-a.u),Math.abs(p.v-a.v))*factor>1.5) continue
          // Use the original edge even if its far end was merged.
          const end=dir>0?edges.find(e=>e[0]===p)[1]:edges.find(e=>e[1]===p)[0]
          const dx=end.u-p.u,dy=end.v-p.v
          const length=Math.max(Math.abs(dx),Math.abs(dy))*factor
          if (length<0.5) continue
          const t=Math.min(0.5,1/length)
          if (!left--) return false
          // A failed merged search saw only this prefix. A bend that
          // changes neither incident edge within it replays that same
          // failure under a smaller budget. Charge its retry slot.
          if (prefix && start+Math.min(k,(k+1)%loop.length)>prefix.last) continue
          const b=loop[k]={u:p.u+t*dx,v:p.v+t*dy}
          if (projectCycles(groups,factor,originalCount,{fits,turns,refine:true,joint,merged,bend:{a,b,p}})) return true
          loop[k]=p
        }
      }
    }
  }
  return false
}

function shortNodes(coords,ox,oy,unit) {
  // On this lattice |x|, |y| < 512. Intersection denominators are
  // <= 2^21, so distinct ordinates differ by at least 2^-42, more
  // than a double step. Use doubles as keys, rationals for predicates.
  const vertices=[],byX=new Map(),rings=[]
  function point(x,y,d=1) {
    const u=x/d,v=y/d
    let col=byX.get(u)
    if (!col) byX.set(u,col=new Map())
    let p=col.get(v)
    if (!p) {
      p={id:vertices.length,x,y,d,u,v,next:[],at:-1}
      vertices.push(p)
      col.set(v,p)
    }
    return p
  }
  for (const {xy:a,bit,hole} of coords) {
    const ring=[]
    let prev,area=0
    for (let k=0;k<a.length;k+=4) {
      const x=(a[k]-ox)/unit,y=(a[k+1]-oy)/unit
      if (!Number.isInteger(x)||!Number.isInteger(y)||Math.abs(x)>=512||Math.abs(y)>=512||
          x*unit+ox!==a[k]||y*unit+oy!==a[k+1]) return
      const p=point(x,y)
      if (prev && prev!==p) {
        area+=prev.x*y-prev.y*x
        ring.push({x:prev.x,y:prev.y,dx:x-prev.x,dy:y-prev.y,points:[prev,p]})
      }
      prev=p
    }
    if (!area) return
    ring.bit=bit
    ring.insideLeft=(area>0)!==hole
    rings.push(ring)
  }
  const originalCount=vertices.length
  if (originalCount>512) return
  // Include ring pairs from the same source. A valid point contact
  // may land inside an edge of another component or its shell.
  for (let i=1;i<rings.length;i++) for (let j=0;j<i;j++)
    for (const a of rings[i]) for (const b of rings[j]) {
      if (Math.max(a.x,a.x+a.dx)<Math.min(b.x,b.x+b.dx)||Math.max(b.x,b.x+b.dx)<Math.min(a.x,a.x+a.dx)||
          Math.max(a.y,a.y+a.dy)<Math.min(b.y,b.y+b.dy)||Math.max(b.y,b.y+b.dy)<Math.min(a.y,a.y+a.dy)) continue
      const x=b.x-a.x,y=b.y-a.y
      const d=a.dx*b.dy-b.dx*a.dy
      const n=x*b.dy-y*b.dx,m=x*a.dy-y*a.dx
      if (d) {
        const t=n/d,s=m/d
        if (t<0||t>1||s<0||s>1) continue
        const p=point((a.x*d+n*a.dx)*Math.sign(d),(a.y*d+n*a.dy)*Math.sign(d),Math.abs(d))
        // Limit the arrangement before allocating and classifying arcs.
        if (vertices.length>512) return
        if (t>0&&t<1) a.points.push(p)
        if (s>0&&s<1) b.points.push(p)
      } else if (!n) {
        for (let k=0;k<2;k++) {
          const p=a.points[k],q=b.points[k]
          if ((p.x-b.x)*(p.x-b.x-b.dx)+(p.y-b.y)*(p.y-b.y-b.dy)<0) b.points.push(p)
          if ((q.x-a.x)*(q.x-a.x-a.dx)+(q.y-a.y)*(q.y-a.y-a.dy)<0) a.points.push(q)
        }
      }
    }
  return {rings,vertices,originalCount}
}

function shortMask(rings,p,q,incident) {
  // Vertical ray from a strictly interior rational point. Numerators
  // and products here are bounded by 2^43, including the direction test.
  const x=p.x+q.x,y=p.y+q.y,d=p.d+q.d
  let mask=0
  // Crossings toggle parity across all rings of the same source.
  for (const ring of rings) {
    if (incident&ring.bit) continue
    for (const e of ring) {
      const u=x-e.x*d
      if ((u<0)!==(u<e.dx*d) && ((e.dy*u-e.dx*(y-e.y*d)>0)===(e.dx>0))) mask^=ring.bit
    }
  }
  return mask
}

// Exact intersections for binary64 coordinates which cannot be represented
// on the short integer lattice. Keep exact rational identities until output.
function wideNodes(coords,ox,oy,unit,adaptive) {
  let shift=1,count=0
  for (const {xy} of coords) {
    count+=xy.length/4
    if (count>(adaptive?120:96)) return
    for (let k=0;k<xy.length;k+=4) for (let j=k;j<k+2;j++) {
      const origin=j===k?ox:oy,v=(xy[j]-origin)/unit
      if (v*unit+origin!==xy[j]) return
      if (!Number.isFinite(v)||Math.abs(v)>2**21) return
      while (!Number.isInteger(v*shift)) {
        shift*=2**16
        if (shift>2**160) return
      }
    }
  }
  const rings=[],vertices=[],keys=new Map()
  function point(x,y,d=1n) {
    if (d<0n) {x=-x;y=-y;d=-d}
    // The quotient only picks a bucket. Cross products establish
    // identity even if different edges use different denominators.
    const key=(x/d)+','+(y/d),first=keys.get(key)
    for (let p=first;p;p=p.other) if (p.x*d===x*p.d && p.y*d===y*p.d) return p
    const den=Number(d)*shift
    const p={id:vertices.length,x,y,d,u:Number(x)/den,v:Number(y)/den,next:[],at:-1,other:first}
    vertices.push(p)
    keys.set(key,p)
    return p
  }
  for (const {xy,bit,hole} of coords) {
    const ring=[]
    let a,area=0n
    for (let k=0;k<xy.length;k+=4) {
      const p=point(BigInt((xy[k]-ox)/unit*shift),BigInt((xy[k+1]-oy)/unit*shift))
      if (a && p!==a) {
        area+=a.x*p.y-a.y*p.x
        ring.push({start:a,end:p,x:a.x,y:a.y,dx:p.x-a.x,dy:p.y-a.y,points:[a,p],
          lo:a.x<p.x?a.x:p.x,hi:a.x>p.x?a.x:p.x})
      }
      a=p
    }
    if (!area) return
    ring.insideLeft=(area>0n)!==hole
    ring.bit=bit
    rings.push(ring)
  }
  const originalCount=vertices.length
  for (let i=1;i<rings.length;i++) for (let j=0;j<i;j++)
    for (const a of rings[i]) for (const b of rings[j]) {
      if (a.hi<b.lo||b.hi<a.lo) continue
      const [u,v]=a.points,[w,z]=b.points
      if (Math.max(u.v,v.v)<Math.min(w.v,z.v)||Math.min(u.v,v.v)>Math.max(w.v,z.v)) continue
      const x=b.x-a.x,y=b.y-a.y,d=a.dx*b.dy-b.dx*a.dy
      const n=x*b.dy-y*b.dx,m=x*a.dy-y*a.dx
      if (d) {
        if (d>0n?n<0n||n>d||m<0n||m>d:n>0n||n<d||m>0n||m<d) continue
        const p=point(a.x*d+n*a.dx,a.y*d+n*a.dy,d)
        if (vertices.length>512) return
        if (n&&n!==d) a.points.push(p)
        if (m&&m!==d) b.points.push(p)
      } else if (!n) {
        for (let k=0;k<2;k++) {
          const p=a.points[k],q=b.points[k]
          if ((p.x-b.x)*(p.x-b.x-b.dx)+(p.y-b.y)*(p.y-b.y-b.dy)<0n) b.points.push(p)
          if ((q.x-a.x)*(q.x-a.x-a.dx)+(q.y-a.y)*(q.y-a.y-a.dy)<0n) a.points.push(q)
        }
      }
    }
  return {rings,vertices,originalCount}
}

// Use the arc midpoint for the vertical ray. All ordinates are bounded
// by 2^21 and converted with at most three roundings. Recheck close
// comparisons and near-zero determinants with the exact rational midpoint.
function wideMask(rings,p,q,incident) {
  const u=(p.u+q.u)/2,v=(p.v+q.v)/2
  const guard=2**-26
  let mask=0,x,y,d
  for (const ring of rings) {
    if (incident&ring.bit) continue
    for (const e of ring) {
      const a=e.start,b=e.end
      if (u<Math.min(a.u,b.u)-guard || u>Math.max(a.u,b.u)+guard || a.u===b.u) continue
      const dx=b.u-a.u,dy=b.v-a.v,det=dy*(u-a.u)-dx*(v-a.v)
      if (Math.abs(u-a.u)>guard && Math.abs(u-b.u)>guard &&
          Math.abs(det)>guard*4*(Math.abs(dx)+Math.abs(dy))) {
        if ((det>0)===(dx>0)) mask^=ring.bit
      } else {
        if (!d) {
          d=2n*p.d*q.d
          x=p.x*q.d+q.x*p.d
          y=p.y*q.d+q.y*p.d
        }
        if (x>=e.lo*d && x<e.hi*d &&
            (e.dy*(x-e.x*d)-e.dx*(y-e.y*d)>0n)===(e.dx>0n)) mask^=ring.bit
      }
    }
  }
  return mask
}
