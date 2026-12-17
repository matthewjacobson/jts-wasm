// The candidate is private and discarded on failure. Only try the other
// end of the interval bracketing each fine ordinate, never a wider grid.
function repairGrid(api,fine,rounded,x,y,grid,scale,validProjection) {
  const validate = () => new api.jts.operation.valid.IsValidOp(rounded).getValidationError()
  const floats = new Float64Array(1), bits = new BigUint64Array(floats.buffer)
  const cell = grid ? (scale<0 ? -scale : 1/scale) : 0
  function alternative(value,origin,local) {
    const delta = local-(value-origin)
    if (!delta) return
    let other
    if (grid) {
      other = grid.makePrecise(value+Math.sign(delta)*cell)
    } else {
      // Without an explicit grid the neighbours are adjacent doubles.
      if (value===0) return
      floats[0] = value
      bits[0] += (value>0)===(delta>0) ? 1n : -1n
      other = floats[0]
    }
    const fraction = delta/(other-value)
    // Increase in squared rounding error in units of this interval.
    if (Number.isFinite(other) && fraction>0 && fraction<1) return {other,cost:1-2*fraction}
  }

  // On a valid projection the original rings are only needed if
  // a candidate contact survives the bounding and orientation tests.
  const rings = []
  for (let i=0;i<rounded.getNumGeometries();i++) {
    const b = rounded.getGeometryN(i)
    for (let j=-1;j<b.getNumInteriorRing();j++) {
      const get = g=>j<0 ? g.getExteriorRing() : g.getInteriorRingN(j)
      let original
      rings.push([get(b),()=>original??=get(fine.getGeometryN(i))])
    }
  }
  const ccw = ring=>api.jts.algorithm.Orientation.isCCW(ring.getCoordinateSequence())
  // Two otherwise valid rings can acquire a new contact during projection.
  // Identify the vertex and the edge containing it. A fine contact must
  // not be opened. Use the same bounded moves as for an invalid projection.
  const {Coordinate}=api.jts.geom
  const orient=api.jts.algorithm.Orientation.index
  function onSegment(a,k,b,j) {
    const px=a[k],py=a[k+1],u=b[j-2],v=b[j-1],w=b[j],z=b[j+1]
    if (px<Math.min(u,w)||px>Math.max(u,w)||py<Math.min(v,z)||py>Math.max(v,z)) return false
    if ((px===u&&py===v)||(px===w&&py===z)) return true
    // Reject a clear nonzero determinant before crossing into Wasm.
    // Near cancellation, underflow and non-finite products go to JTS.
    const l=(w-u)*(py-v),r=(z-v)*(px-u),sum=Math.abs(l)+Math.abs(r)
    if (sum>=1e-290 && Math.abs(l-r)>8*Number.EPSILON*sum) return false
    return orient(new Coordinate(u,v),new Coordinate(w,z),new Coordinate(px,py))===0
  }
  function collision() {
    if (rings.length<2) return
    let work=0
    const data=rings.map(([ring,original])=>{
      const r=ring.toFloat64Array()
      let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
      for (let k=2;k<r.length;k+=2) {
        left=Math.min(left,r[k])
        right=Math.max(right,r[k])
        bottom=Math.min(bottom,r[k+1])
        top=Math.max(top,r[k+1])
      }
      return {ring,original,r,left,right,bottom,top}
    })
    for (const a of data) for (const b of data) {
      if (a===b) continue
      work+=(a.r.length-2)*(b.r.length-2)/4
      if (work>250000) return
      if (a.left>b.right||a.right<b.left||a.bottom>b.top||a.top<b.bottom) continue
      for (let i=2;i<a.r.length;i+=2) {
        if (a.r[i]<b.left||a.r[i]>b.right||a.r[i+1]<b.bottom||a.r[i+1]>b.top) continue
        let hit
        for (let j=2;j<b.r.length;j+=2) {
          if (!onSegment(a.r,i,b.r,j)) continue
          const s=a.s??=a.original().toFloat64Array(),t=b.s??=b.original().toFloat64Array()
          hit??={px:a.r[i],py:a.r[i+1],a:a.ring,b:b.ring,i,j}
          // Consecutive vertices may collapse to one grid point. Check
          // every incident fine edge before classifying the contact.
          if (onSegment(s,i,t,j)) { hit=null; break }
        }
        if (hit) {
          const {px,py}=hit
          let existing=false
          for (let k=2;k<a.r.length && !existing;k+=2) {
            if (k===i||a.r[k]!==px||a.r[k+1]!==py) continue
            for (let j=2;j<b.r.length;j+=2) {
              if (onSegment(a.r,k,b.r,j)&&onSegment(a.s,k,b.s,j)) { existing=true; break }
            }
          }
          if (!existing) return hit
        }
      }
    }
  }
  let budget=96
  function repair(error,depth,hit,flipped) {
    const code=error?.getErrorType()
    // A disconnected interior (4) can be caused by snapped edges
    // at the reported point. Search the same sites as for a crossing (5).
    const type=code===4?5:code
    if (!flipped && !hit && type!==5 && type!==6 && type!==9) return false
    const point=error?.getCoordinate()
    if (!flipped && !hit && !point) return false
    const px=flipped?0:hit?hit.px:point.getX(),py=flipped?0:hit?hit.py:point.getY()
    const radius = 4*Math.max(cell,Number.EPSILON*Math.max(Math.abs(px),Math.abs(py)))
    const choices = []
    const nearest = (a,b)=>a.distance-b.distance || a.cost-b.cost
    for (const [ring,original] of rings) {
      if (flipped && flipped!==ring) continue
      if (hit && hit.a!==ring && hit.b!==ring) continue
      const r = ring.toFloat64Array()
      if (!flipped && !hit && type!==5 && !r.some((v,k)=>k%2===0 && v===px && r[k+1]===py)) continue
      const s = original().toFloat64Array(), seq = ring.getCoordinateSequence()
      if (r.length!==s.length) return false
      // A ring can double back over a fixed vertex when an adjacent
      // off-grid endpoint rounds onto the same line. Include the endpoints
      // of the segment passing through the error, never move the fixed point.
      const ends = new Set()
      if (type===5) for (let k=2;k<r.length;k+=2) {
        // A crossing on a long, almost parallel pair can lie far from
        // either endpoint. Include endpoints of segments near the site.
        const u=r[k-2], v=r[k-1], dx=r[k]-u, dy=r[k+1]-v
        const t=Math.max(0,Math.min(1,((px-u)*dx+(py-v)*dy)/(dx*dx+dy*dy)))
        if (Math.hypot(px-u-t*dx,py-v-t*dy)<=radius) {
          ends.add(k)
          ends.add(k===2?r.length-2:k-2)
        }
      }
      if (type===6) for (let k=2;k<r.length;k+=2) {
        if ((r[k]===px && r[k+1]===py) || (r[k-2]===px && r[k-1]===py)) continue
        if (px<Math.min(r[k-2],r[k]) || px>Math.max(r[k-2],r[k]) ||
            py<Math.min(r[k-1],r[k+1]) || py>Math.max(r[k-1],r[k+1])) continue
        if (api.jts.algorithm.Orientation.index(seq.getCoordinate(k/2-1),seq.getCoordinate(k/2),point)===0) {
          ends.add(k)
          ends.add(k===2?r.length-2:k-2)
        }
      }
      let contact
      for (let k=2;k<r.length;k+=2) {
        const u = r[k], v = r[k+1]
        const distance = flipped?0:Math.hypot(u-px,v-py)
        if (hit) {
          if (ring===hit.a?k!==hit.i:k!==hit.j && k!==(hit.j===2?r.length-2:hit.j-2)) continue
        } else if (type===6) {
          if (distance!==0 && !ends.has(k)) continue
          // A point contact perturbed only by local arithmetic noise
          // cannot be reliably classified as a narrow passage.
          const tolerance = 8*Number.EPSILON*Math.max(Math.abs(s[k]),Math.abs(s[k+1]))
          if (!distance && contact && Math.hypot(s[k]-s[contact],s[k+1]-s[contact+1])<=tolerance) return false
          if (!distance) contact = k
        } else if (type===5 && distance>radius && !ends.has(k)) continue
        const dx = alternative(u,x,s[k]), dy = alternative(v,y,s[k+1])
        if (!dx && !dy) continue
        function set(p,q) {
          seq.setOrdinate(k/2,0,p)
          seq.setOrdinate(k/2,1,q)
          if (k===r.length-2) {
            seq.setOrdinate(0,0,p)
            seq.setOrdinate(0,1,q)
          }
        }
        function add(p,q,cost) {
          const move = {distance,cost,seq,k,apply:()=>set(p,q),undo:()=>set(u,v)}
          if (choices.length===12 && nearest(move,choices[11])>=0) return
          choices.push(move)
          choices.sort(nearest)
          if (choices.length>12) choices.pop()
        }
        if (dx) add(dx.other,v,dx.cost)
        if (dy) add(u,dy.other,dy.cost)
        if (dx && dy) add(dx.other,dy.other,dx.cost+dy.cost)
      }
    }
    function valid() {
      budget--
      rounded.geometryChanged()
      const next=validate()
      if (!next) {
        const reversed=rings.find(([r,s])=>ccw(r)!==ccw(s()))
        if (reversed) {
          // A separate narrow ring can invert while still passing JTS
          // validity. Give that ring its own search within the same budget.
          if (hit||depth>=3||budget<=0||reversed[0]===flipped) return false
          return repair(null,depth+1,null,reversed[0])
        }
        if (!hit) return true
        const more=collision()
        if (!more) return true
        if (more.px===px&&more.py===py) return false
        return depth<3 && budget>0 && repair(null,depth+1,more)
      }
      if (hit||depth>=3||budget<=0) return false
      const q=next.getCoordinate()
      if (!q || Math.hypot(q.getX()-px,q.getY()-py)<=radius) return false
      return repair(next,depth+1)
    }
    choices.sort((a,b)=>a.cost-b.cost)
    for (const a of choices) {
      if (budget<=0) return false
      a.apply()
      if (valid()) return true
      a.undo()
    }
    for (const [i,a] of choices.entries()) for (const b of choices.slice(i+1)) {
      if (a.seq===b.seq && a.k===b.k) continue
      if (budget<=0) return false
      a.apply()
      b.apply()
      if (valid()) return true
      b.undo()
      a.undo()
    }
    return false
  }
  if (!validProjection && !repair(validate(),0)) return false
  const hit=collision()
  if (hit && budget>0 && !repair(null,0,hit)) rounded.geometryChanged()
  return true
}
