/** Error at a specific feature or geometry, with the original engine error attached. */
export class GeoJSONError extends TypeError {
  constructor(code, path, cause) {
    super(path + ' — ' + (cause?.message ?? String(cause)), { cause })
    this.name = 'GeoJSONError'
    this.code = code
    this.path = path
  }
}

// Metadata stays in JS. Return fresh containers and omit stale bounding boxes.
export function createGeoJSON(engine) {
  const { Geometry, GeometryFactory } = engine.jts.geom
  const factory = new GeometryFactory()
  function convert(value, writing, layout) {
    function geometry(g, path) {
      try {
        if (!writing) return factory.fromGeoJSON(g)
        if (!(g instanceof Geometry)) throw TypeError('Expected geometry from this engine')
        return g.toGeoJSON(layout)
      } catch (cause) {
        throw new GeoJSONError(writing ? 'WRITE_GEOMETRY' : 'READ_GEOMETRY', path, cause)
      }
    }
    function feature(f, path) {
      if (f?.type !== 'Feature') throw new GeoJSONError('INVALID_FEATURE', path, 'Expected Feature')
      const { id, properties, geometry: g } = f
      if (id !== undefined && typeof id !== 'string' && !Number.isFinite(id))
        throw new GeoJSONError('INVALID_FEATURE', path+'.id', 'Expected string or finite number')
      if (properties !== null && (typeof properties !== 'object' || Array.isArray(properties)))
        throw new GeoJSONError('INVALID_FEATURE', path+'.properties', 'Expected object or null')
      const out = { type:'Feature', properties, geometry:g===null ? null : geometry(g,path+'.geometry') }
      if (id !== undefined) out.id = id
      return out
    }
    if (value?.type === 'Feature') return feature(value,'$')
    if (value?.type === 'FeatureCollection') {
      if (!Array.isArray(value.features))
        throw new GeoJSONError('INVALID_FEATURE', '$.features', 'Expected an array')
      return { type:'FeatureCollection', features:Array.from(value.features,(f,i)=>feature(f,'$.features['+i+']')) }
    }
    return geometry(value,'$')
  }
  return {
    read: value => convert(value,false),
    write: (value,layout='XY') => convert(value,true,layout)
  }
}
