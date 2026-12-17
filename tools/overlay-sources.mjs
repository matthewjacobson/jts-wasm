// Each bit represents one inside/outside assignment of the input polygons.
// Bit zero (outside every input) stays clear for every bounded expression.
function overlaySources(api, inputs, scale) {
  if (!Array.isArray(inputs) || inputs.length < 2 || inputs.length > 6)
    throw RangeError('Expected two to six polygon sources')
  if (scale !== undefined && (!Number.isFinite(scale) || scale === 0))
    throw TypeError('Expected a finite nonzero precisionScale')
  const {Polygon, MultiPolygon, PrecisionModel} = api.jts.geom
  const grid = scale === undefined ? null : new PrecisionModel(scale)
  // Exact integer multiples on a binary grid need no scalar Wasm calls.
  const factor=scale<0?1/(-scale):scale
  const binary=grid && factor>0 && Number.isFinite(factor) && (scale>0 || 1/factor===-scale) &&
    2**Math.floor(Math.log2(factor))===factor
  const offGrid=v=>!(binary && Number.isSafeInteger(v*factor) && v*factor/factor===v) && grid.makePrecise(v)!==v
  const sources = Array.from(inputs, g => {
    if (!(g instanceof Polygon || g instanceof MultiPolygon))
      throw TypeError('Expected a Polygon or MultiPolygon from this engine')
    const xy = g.toFloat64Array()
    if (!xy.every(Number.isFinite) || !g.isValid()) throw RangeError('Expected valid finite polygon sources')
    if (g.getSRID() !== inputs[0].getSRID()) throw RangeError('Expected a common SRID')
    // Apply any explicit grid once, including for expressions which reduce
    // to an uncut source. Preserve on-grid vertices and ring ordering.
    return grid && xy.some(offGrid)
      ? api.robustOverlay(g,g,'union',scale) : g.copy()
  })
  const empty = sources[0].getFactory().createPolygon()
  empty.setSRID(sources[0].getSRID())
  const masks = new WeakMap()
  const cache = new Map()
  const overlay = (a,b,op) => api.robustOverlay(a,b,op,scale)

  // All direct evaluations use the same exact local translation.
  let x,y
  function frame() {
    const envs = sources.map(g=>g.getEnvelopeInternal())
    // Subtraction is exact within a factor of two (Sterbenz).
    function origin(lo,hi) {
      const min = Math.min(...envs.map(e=>e[lo]()))
      const max = Math.max(...envs.map(e=>e[hi]()))
      return min>0 && max<=2*min ? min : max<0 && min>=2*max ? max : 0
    }
    x = origin('getMinX','getMaxX')
    y = origin('getMinY','getMaxY')
  }

  const rings = g => Array.from({length:g.getNumGeometries()},
    (_,n)=>g.getGeometryN(n).getNumInteriorRing()).sort((a,b)=>a-b).join()

  // Reproject the entire expression from its snapped inputs. Nested
  // cuts must never choose unrelated grids for individual operands.
  function project(inputs,bits,adaptive) {
    let result=smallRestore(api,inputs,x,y,grid,scale,bits,adaptive)
    if (adaptive?.retry) {
      let best=Infinity,gridBest=Infinity,invalid
      const wider=[],range=[]
      function attempt(k,extend,extended=false,turns=false) {
        const next=scale<0?scale/2**k:scale*2**k
        if (!next || !Number.isFinite(next) || !Number.isFinite(1/next)) return
        const model=new PrecisionModel(next),trial={factor:2**k,extend,extended,turns,plan:adaptive.plan,output:adaptive.output}
        const candidate=smallRestore(api,inputs,x,y,model,next,bits,trial)
        if (trial.invalid && !turns) (invalid??=[]).push([k,extend,extended])
        if (trial.range) range[k]=trial.range
        if (trial.wider) wider[k]=trial.wider
        if (candidate && trial.gridLoss<gridBest) gridBest=trial.gridLoss
        if (candidate && trial.loss<best) {
          result=candidate
          best=trial.loss
          adaptive.refinements=k
          adaptive.precisionScale=next
        }
      }
      const {limit,preferred,tolerance}=adaptive
      let ceiling=adaptive.areaLimit??limit
      for (let k=1;k<=preferred && best;k++) attempt(k,false)
      if (preferred<limit && best===Infinity) {
        let start=preferred+1
        // An extra precision allowance can avoid the wider merge tree.
        // Find a grid with at most three sub-cell boundary segments.
        // This only orders probes. Always validate the actual projection.
        if (wider.length && adaptive.plan) {
          levels: for (;start<limit;start++) {
            const cell=1/(adaptive.baseFactor*2**start)
            let short=0
            for (const group of adaptive.plan.groups) for (const loop of group) {
              let a=loop.at(-1)
              for (const b of loop) {
                if (Math.max(Math.abs(a.u-b.u),Math.abs(a.v-b.v))<cell && ++short>3)
                  continue levels
                a=b
              }
            }
            break
          }
        }
        // If the prediction misses, keep every skipped level reachable.
        for (let k=start;k<=limit && best===Infinity;k++) attempt(k,false)
        if (best===Infinity) ceiling=Math.min(ceiling,start-1)
        for (let k=preferred+1;k<start && best===Infinity;k++) attempt(k,false)
      }
      // Try at most two unvisited finer grids, finest first. A missed
      // prediction may have already exhausted the top of the range.
      // Keep the incumbent unless a complete projection scores better.
      if (tolerance!==undefined && best<Infinity) {
        const floor=Math.max(preferred,adaptive.refinements,ceiling-2)
        // Keep the original grid probes available even when output
        // error happens to reach the target sooner.
        for (let k=ceiling;k>floor && best && (best>tolerance || gridBest<Infinity && gridBest>tolerance);k--)
          attempt(k,false)
      }
      // The wider merge search can succeed on a coarser grid even
      // when a finer one fails. Keep every allowed grid reachable.
      for (let k=adaptive.limit;k && best===Infinity;k--) if (wider[k]) attempt(k,wider[k])
      // Only revisit decimal grids rejected by the absolute index cap.
      // Preserve successful selections and exhaust ordinary trials first.
      // Leave the last binade for cases that need its extra precision.
      for (let band=1;band<=2 && best===Infinity;band++) {
        for (let pass=1;pass<=2 && best===Infinity;pass++) {
          for (let k=range.length-1;k>0 && best===Infinity;k--)
            if (range[k]===band) attempt(k,false,pass)
          for (let k=range.length-1;k>0 && best===Infinity;k--)
            if (range[k]===band && wider[k]) attempt(k,wider[k],pass)
        }
      }
      // Reopen only failed materializations, after every existing
      // recovery has failed. The original depth limit still applies.
      if (invalid && best===Infinity) for (const args of invalid) {
        attempt(...args,true)
        if (best<Infinity) break
      }
    }
    return result
  }

  // A partial restoration (A minus B) union (A intersect C) has a
  // common factor. Compute A minus (B minus C) in one shared local
  // frame so that crossing points need the output grid only once.
  function partialRestore(bits,adaptive) {
    // Membership masks for the eight assignments in three variables.
    const membership = [0xaa,0xcc,0xf0]
    for (let i=0;i<3;i++) for (let j=0;j<3;j++) {
      if (i===j) continue
      const k = 3-i-j
      if (Number(bits) !== (membership[i] & ~(membership[j] & ~membership[k]))) continue
      const small=project([sources[i],sources[j],sources[k]],undefined,adaptive)
      if (small) {
        small.setSRID(sources[i].getSRID())
        return small
      }
      const translate = api.jts.geom.util.AffineTransformation.translationInstance
      const shift = (x || y) && translate(-x,-y)
      const local = shift ? sources.map(g=>shift.transform(g)) : sources
      try {
        const operands=[local[i],local[j],local[k]]
        const nodes=sharedNodes(api,operands)
        const {inputs:[base,left,right],cutScale,check}=nodes??{inputs:operands}
        const evaluateCut = (left,right) => {
          let cut
          try {
            cut = api.robustOverlay(left,right,'difference',cutScale)
          } catch (e) {
            // A constructed node can require more than one local ULP.
            // Retry just this cut before abandoning the factored expression.
            if (!cutScale || !e.message?.includes('Robust overlay rejected')) throw e
            cut = api.robustOverlay(left,right,'difference')
          }
          let fine = api.robustOverlay(base,cut,'difference')
          if (check && !check.accept(fine)) {
            // Resolve a lost cap on a half-step local grid. Only the
            // intermediate cut changes precision, never the user's grid.
            const retry = api.robustOverlay(base,cut,'difference',check.scale)
            if (!check.accept(retry)) throw Error('Robust overlay rejected: missing restored corner')
            fine=retry
          }
          let result = shift ? translate(x,y).transform(fine) : fine
          if (grid) result = api.jts.precision.GeometryPrecisionReducer.reducePointwise(result,grid)
          return {fine,result}
        }
        const {fine,result} = evaluateCut(left,right)
        if (result instanceof Polygon || result instanceof MultiPolygon) {
          const valid = result.isValid()
          if (result===fine ? valid : repairGrid(api,fine,result,x,y,grid,scale,valid)) {
            let output = result
            const edges = nodes===undefined && valid && contactNodes(api,local[i],local[j],local[k],fine)
            if (edges) {
              // Keep a valid first projection on a failed or redundant retry.
              try {
                const retry = evaluateCut(...edges).result
                if (retry.isValid() && rings(retry)!==rings(result)) output = retry
              } catch (e) {
                if (!e.message?.includes('Robust overlay rejected')) throw e
              }
            }
            output.setSRID(sources[i].getSRID())
            return output
          }
        }
      } catch (e) {
        if (!e.message?.includes('Robust overlay rejected')) throw e
      }
      // Split on the restoring polygon even when it was supplied
      // first. A different split can change point contacts on the grid.
      const inside = overlay(sources[i],sources[k],'intersection')
      return overlay(overlay(sources[i],sources[j],'difference'),inside,'union')
    }
  }

  // Split the truth table on the last source X. The low half applies
  // outside X and the high half inside X. If high includes the unbounded
  // exterior, represent that half by subtracting its bounded complement.
  function evaluate(bits,n,adaptive) {
    if (bits === 0n) return empty
    const width = 1n << BigInt(n-1)
    const full = (1n << width) - 1n
    const low = bits & full, high = bits >> width
    const last = sources[n-1]
    if (low === high) return evaluate(low,n-1)
    if (low === 0n && high === full) return last
    const key = (bits << 3n) | BigInt(n)
    if (!adaptive && cache.has(key)) return cache.get(key)
    let factored
    if (n>=3 && n===sources.length) {
      if (x===undefined) frame()
      if (n===3) factored=partialRestore(bits,adaptive)
      if (!factored) {
        // Do not subdivide a result at boundaries of unused sources.
        let relevant=true
        for (let j=0;j<n && relevant;j++) {
          const stride=1n<<BigInt(j)
          // Repeat stride ones, then stride zeroes, across the table.
          const alternating=((1n<<(width*2n))-1n)/((1n<<stride)+1n)
          relevant=!!((bits^(bits>>stride))&alternating)
        }
        if (relevant) {
          factored=project(sources,bits,adaptive)
          if (factored) factored.setSRID(sources[0].getSRID())
        }
      }
    }
    const result = factored ?? split(low,high,full,last,n)
    if (!adaptive) remember(key,result)
    return result
  }

  function remember(key,result) {
    // Bound strict and refined entries together.
    if (cache.size === 32) cache.delete(cache.keys().next().value)
    cache.set(key,result)
  }

  function split(low,high,full,x,n) {
    let result
    if (high === 0n) result = overlay(evaluate(low,n-1),x,'difference')
    else if (high === full) result = overlay(evaluate(low,n-1),x,'union')
    else if ((low ^ high) === full) result = overlay(evaluate(low,n-1),x,'symDifference')
    else {
      const inside = (high & 1n)
        ? overlay(x,evaluate(full ^ high,n-1),'difference')
        : overlay(evaluate(high,n-1),x,'intersection')
      if (low === 0n) result = inside
      else {
        const outside = evaluate(low,n-1)
        result = overlay((low & high) === low ? outside : overlay(outside,x,'difference'),inside,'union')
      }
    }
    return result
  }

  function adaptiveGeometry(bits,limit=3,{preferredRefinements:preferred=limit,relativeAreaTolerance:tolerance,areaScoring='grid'}={}) {
    if (!grid) throw TypeError('Adaptive grid requires an explicit precisionScale')
    if (!Number.isInteger(limit) || limit<0 || limit>10)
      throw RangeError('Expected maxRefinements from 0 to 10')
    if (preferred!==limit && (!Number.isInteger(preferred) || preferred<1 || preferred>limit))
      throw RangeError('Expected preferredRefinements from 1 to maxRefinements')
    if (tolerance!==undefined && (!Number.isFinite(tolerance) || tolerance<0))
      throw RangeError('Expected a nonnegative finite relativeAreaTolerance')
    if (areaScoring!=='grid' && areaScoring!=='output')
      throw RangeError("Expected areaScoring 'grid' or 'output'")
    const output=areaScoring==='output'
    // Nested binary cuts always use the strict cache. Reserve negative
    // keys for whole selections so a fine result cannot leak into them.
    const id=-1n-(bits<<8n)-BigInt(limit*16+preferred)
    const key=output?id+'/output/'+tolerance:tolerance===undefined?id:id+'/'+tolerance
    let entry=cache.get(key)
    if (!entry) {
      const trial={limit,preferred,tolerance,output,precisionScale:scale,refinements:0}
      let geometry=evaluate(bits,sources.length,sources.length>=3?trial:undefined)
      if (trial.probe && (trial.probe.getNumGeometries()>geometry.getNumGeometries() ||
          (trial.probe.getNumGeometries()===geometry.getNumGeometries() &&
            (geometry instanceof Polygon || geometry instanceof MultiPolygon) && rings(trial.probe)!==rings(geometry)))) {
        geometry=trial.probe
        geometry.setSRID(sources[0].getSRID())
      }
      const {precisionScale,refinements}=trial
      entry={geometry,precisionScale,refinements,unresolved:!!trial.retry && !refinements}
      remember(key,entry)
    }
    return {...entry,geometry:entry.geometry.copy()}
  }

  function mask(other) {
    if (!masks.has(other)) throw TypeError('Expected a selection from the same overlay sources')
    return masks.get(other)
  }
  function select(bits) {
    const selection = Object.freeze({
      intersection: other => select(bits & mask(other)),
      union: other => select(bits | mask(other)),
      difference: other => select(bits & ~mask(other)),
      symDifference: other => select(bits ^ mask(other)),
      toGeometry: () => evaluate(bits,sources.length).copy(),
      toAdaptiveGeometry: (limit,options) => adaptiveGeometry(bits,limit,options)
    })
    masks.set(selection,bits)
    return selection
  }
  return sources.map((_,i) => {
    let bits = 0n
    for (let j=1; j < (1 << sources.length); j++)
      if (j & (1 << i)) bits |= 1n << BigInt(j)
    return select(bits)
  })
}
