  if (overlayArea) Object.defineProperty(api,'__overlayArea',{value:bind(overlayArea)})
  if (robustOverlay) {
    api.overlaySources = (inputs,scale) => overlaySources(api,inputs,scale)
    const codes = {intersection:1,union:2,difference:3,symDifference:4}
    api.robustOverlay = (a,b,op,precisionScale) => {
      if (!(a instanceof api.jts.geom.Geometry) || !(b instanceof api.jts.geom.Geometry))
        throw TypeError('Expected two geometries from this JTS engine')
      if (typeof op !== 'string' || !Object.hasOwn(codes,op)) throw TypeError('Unknown polygon overlay')
      if (precisionScale !== undefined && (!Number.isFinite(precisionScale) || precisionScale===0))
        throw TypeError('Expected a finite nonzero precisionScale')
      return wrap(robustOverlay(unwrap(a),unwrap(b),codes[op],precisionScale ?? 0))
    }
  }
