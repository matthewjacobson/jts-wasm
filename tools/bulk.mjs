// Embedded in each generated class build. PackedCoordinateSequence.Double
// accepts one copied Float64Array and retains its layout inside JTS.
function installBulk(api, unwrap) {
  const { Geometry, GeometryFactory, Point, LineString, Polygon, MultiPoint, impl } = api.jts.geom
  const Packed = impl.PackedCoordinateSequence$Double
  const dimensions = { XY:2, XYZ:3, XYM:3, XYZM:4 }
  function stride(layout) {
    if (typeof layout !== 'string' || !Object.hasOwn(dimensions,layout)) throw TypeError('Expected XY, XYZ, XYM or XYZM')
    return dimensions[layout]
  }
  function sequence(data,layout) {
    const n = stride(layout)
    if (!(data instanceof Float64Array)) throw TypeError('Expected Float64Array')
    if (data.length % n) throw RangeError('Incomplete ' + layout + ' coordinate')
    return new Packed(data,n,layout.endsWith('M') ? 1 : 0)
  }
  function define(proto,key,value) {
    Object.defineProperty(proto,key,{value,configurable:true,writable:true})
  }
  for (const name of ['createPoint','createMultiPoint','createLineString','createLinearRing']) {
    define(GeometryFactory.prototype,name+'Flat',function(data,layout='XY') {
      return this[name](sequence(data,layout))
    })
  }
  define(GeometryFactory.prototype,'createPolygonFlat',function(shell,holes=[],layout='XY') {
    if (!Array.isArray(holes)) throw TypeError('Expected an array of holes')
    if (!holes.length) return this.createPolygon(sequence(shell,layout))
    const ring = data => this.createLinearRingFlat(data,layout)
    return this.createPolygon(ring(shell),holes.map(ring))
  })
  define(Geometry.prototype,'toFloat64Array',function(layout='XY') {
    stride(layout)
    return unwrap(this).__flat(layout.includes('Z'),layout.includes('M'))
  })

  function rings(polygon) {
    if (polygon.isEmpty()) return []
    const result = [polygon.getExteriorRing()]
    const count = polygon.getNumInteriorRing()
    for (let i = 0; i < count; i++) result.push(polygon.getInteriorRingN(i))
    return result
  }

  // Emit the same big-endian XY bytes as the default JTS WKBWriter. Write
  // directly into the final buffer and keep collection handling in JTS.
  let writer, reader, factory
  define(Geometry.prototype,'toWKB',function() {
    const line = this instanceof LineString
    if (!line && !(this instanceof Polygon)) {
      writer ??= new api.jts.io.WKBWriter()
      const bytes = writer.write(this)
      return new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    }
    const parts = line ? [this] : rings(this)
    const bytes = new Uint8Array(9 + (line ? 0 : 4 * parts.length) + this.getNumPoints()*16)
    const view = new DataView(bytes.buffer)
    view.setUint32(1,line ? 2 : 3)
    let offset = 5
    if (!line) {
      view.setUint32(offset,parts.length)
      offset += 4
    }
    for (const part of parts) {
      const xy = part.toFloat64Array()
      view.setUint32(offset,xy.length/2)
      offset += 4
      for (let i = 0; i < xy.length; i++, offset += 8) view.setFloat64(offset,xy[i])
    }
    return bytes
  })

  const nativeLittleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0]===1
  api.readWKB = bytes => {
    if (!(bytes instanceof Uint8Array || bytes instanceof Int8Array)) throw TypeError('Expected Uint8Array or Int8Array')
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    if (view.byteLength < 5 || bytes[0] > 1 || bytes[0] < 0) throw RangeError('Invalid WKB header')
    const little = bytes[0] === 1
    const type = view.getUint32(1,little)
    if (type !== 2 && type !== 3) {
      reader ??= new api.jts.io.WKBReader()
      return reader.read(bytes)
    }
    factory ??= new GeometryFactory()
    let offset = 5
    function count() {
      const n = view.getUint32(offset,little)
      offset += 4
      return n
    }
    const size = type === 2 ? 1 : count()
    if (size > (view.byteLength-offset)/4) throw RangeError('Invalid WKB ring count')
    const parts = []
    for (let i = 0; i < size; i++) {
      const n = count()
      if (n > (view.byteLength-offset)/16) throw RangeError('Truncated WKB coordinates')
      const xy = new Float64Array(n*2)
      if (little===nativeLittleEndian) {
        // WKB offsets need not be double-aligned. Copy the entire coordinate
        // range in one operation, including from a shared input snapshot.
        new Uint8Array(xy.buffer).set(new Uint8Array(bytes.buffer,bytes.byteOffset+offset,xy.byteLength))
        offset += xy.byteLength
      } else {
        for (let k=0;k<xy.length;k++,offset+=8) xy[k] = view.getFloat64(offset,little)
      }
      parts.push(xy)
    }
    if (offset !== view.byteLength) throw RangeError('Unexpected trailing WKB data')
    if (type === 2) return factory.createLineStringFlat(parts[0])
    return size ? factory.createPolygonFlat(parts[0],parts.slice(1)) : factory.createPolygon()
  }

  // GeoJSON geometry objects only. Avoid WKT formatting/parsing and a
  // separate Java/JS call for every position.
  function positions(g,layout) {
    const a = g.toFloat64Array(layout)
    const out = new Array(a.length/layout.length)
    for (let i=0,k=0;i<a.length;i+=layout.length,k++) {
      const x=a[i], y=a[i+1], z=a[i+2]
      if (!Number.isFinite(x) || !Number.isFinite(y) || (layout==='XYZ' && !Number.isFinite(z)))
        throw RangeError('Nonfinite GeoJSON ordinate')
      out[k] = layout==='XY' ? [x,y] : [x,y,z]
    }
    return out
  }
  define(Geometry.prototype,'toGeoJSON',function(layout='XY') {
    if (layout !== 'XY' && layout !== 'XYZ') throw TypeError('Expected XY or XYZ')
    if (this instanceof Point) return {type:'Point',coordinates:positions(this,layout)[0] ?? []}
    if (this instanceof LineString) return {type:'LineString',coordinates:positions(this,layout)}
    if (this instanceof Polygon) return {type:'Polygon',coordinates:rings(this).map(r=>positions(r,layout))}
    const type = this.getGeometryType()
    const size = this.getNumGeometries()
    if (this instanceof MultiPoint && size === this.getNumPoints()) return {type,coordinates:positions(this,layout)}
    const children = Array.from({length:size},(_,i)=>this.getGeometryN(i).toGeoJSON(layout))
    return type === 'GeometryCollection' ? {type,geometries:children} : {type,coordinates:children.map(g=>g.coordinates)}
  })

  function pack(coords,layout) {
    if (!Array.isArray(coords)) throw TypeError('Expected GeoJSON positions')
    const n = layout.length
    const data = new Float64Array(coords.length*n)
    let k=0
    for (const p of coords) {
      if (!Array.isArray(p) || p.length !== n) throw TypeError('Expected consistent XY or XYZ positions')
      for (const v of p) {
        if (!Number.isFinite(v)) throw RangeError('Nonfinite GeoJSON ordinate')
        data[k++] = v
      }
    }
    return data
  }
  function axes(first) {
    return first?.length === 3 ? 'XYZ' : 'XY'
  }
  define(GeometryFactory.prototype,'fromGeoJSON',function({type,coordinates:c,geometries}) {
    if (type === 'GeometryCollection') return this.createGeometryCollection(geometries.map(g=>this.fromGeoJSON(g)))
    if (!Array.isArray(c)) throw TypeError('Expected GeoJSON geometry coordinates')
    switch (type) {
      case 'Point': {
        const layout = axes(c)
        return this.createPointFlat(pack(c.length ? [c] : [],layout),layout)
      }
      case 'MultiPoint':
        if (c.some(p=>Array.isArray(p) && !p.length))
          return this.createMultiPoint(c.map(coordinates=>this.fromGeoJSON({type:'Point',coordinates})))
        // fall through
      case 'LineString': {
        const layout = axes(c[0])
        return this['create'+type+'Flat'](pack(c,layout),layout)
      }
      case 'Polygon': {
        if (!c.length) return this.createPolygon()
        const layout = axes(c[0][0])
        return this.createPolygonFlat(pack(c[0],layout),c.slice(1).map(r=>pack(r,layout)),layout)
      }
      case 'MultiLineString':
      case 'MultiPolygon':
        return this['create'+type](c.map(coordinates=>this.fromGeoJSON({type:type.slice(5),coordinates})))
      default: throw TypeError('Unsupported GeoJSON geometry type')
    }
  })
}
