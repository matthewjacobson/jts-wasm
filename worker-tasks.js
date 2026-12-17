import { taskExtension } from './worker-options.js'

// All geometry objects stay in this engine. Only data, scalars and handles
// cross the worker boundary. The benchmark runs these same jobs locally.
export function geometryTasks(api) {
  const stored = new Map()
  let next = 0
  let factory
  function geometry(input) {
    if (typeof input === 'string') return api.read(input)
    if (input instanceof Uint8Array || input instanceof Int8Array) return api.readWKB(input)
    if (input && Object.hasOwn(input,'ref')) {
      if (!stored.has(input.ref)) throw TypeError('Unknown geometry reference')
      return stored.get(input.ref)
    }
    if (!input || !input.type) throw TypeError('Expected WKT, WKB, GeoJSON or a stored geometry')
    factory ??= new api.jts.geom.GeometryFactory()
    return factory.fromGeoJSON(input)
  }
  const overlayCodes = {intersection:1,union:2,difference:3,symDifference:4}
  const extend = taskExtension(api,geometry,overlayCodes)
  function run(task,transfer) {
    const {op,a,b,distance,precisionScale,format='wkb'} = task
    if (precisionScale!==undefined && (!Object.hasOwn(overlayCodes,op) ||
        !Number.isFinite(precisionScale) || precisionScale===0))
      throw TypeError('Expected a finite nonzero precisionScale for a binary overlay')
    let result = extend(task)
    if (typeof result === 'number') return result
    const left = result === undefined ? geometry(a) : undefined
    if (result === undefined) switch (op) {
      case 'area': return left.getArea()
      case 'length': return left.getLength()
      case 'isValid': return left.isValid()
      case 'intersects':
      case 'contains':
      case 'distance': return left[op](geometry(b))
      case 'intersection':
      case 'union':
      case 'difference':
      case 'symDifference': {
        const right = geometry(b)
        result = precisionScale===undefined ? left[op](right) :
          api.jts.operation.overlayng.OverlayNG.overlay(left,right,overlayCodes[op],new api.jts.geom.PrecisionModel(precisionScale))
        break
      }
      case 'buffer':
        if (!Number.isFinite(distance)) throw TypeError('Expected a finite buffer distance')
        result = left.buffer(distance)
        break
      case 'fix': result = left.fix(); break
      case 'convexHull': result = left.convexHull(); break
      case 'convert': result = left; break
      default: throw TypeError('Unknown geometry operation')
    }
    switch (format) {
      case 'area': return result.getArea()
      case 'wkt': return result.write()
      case 'geojson': return result.toGeoJSON()
      case 'xy':
      case 'wkb': {
        const data = format === 'xy' ? result.toFloat64Array() : result.toWKB()
        transfer?.push(data.buffer)
        return data
      }
      default: throw TypeError('Unknown geometry format')
    }
  }
  return {
    run,
    store(input) {
      const value = geometry(input)
      stored.set(++next,value)
      return next
    },
    release(id) { stored.delete(id) }
  }
}
