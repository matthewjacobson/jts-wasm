// The classes belong to one engine. Never pass a handle to a different Wasm heap.
function nativeAPI(api, rows, geometryExtras, overlayArea, robustOverlay) {
  const raw = Symbol('JTS handle')
  const classes = []
  function unwrap(value) {
    if (value == null || typeof value !== 'object' || ArrayBuffer.isView(value)) return value
    if (Array.isArray(value)) return value.map(unwrap)
    if (!value[raw]) throw new TypeError('Expected an object from this JTS engine')
    return value[raw]
  }
  function wrap(value) {
    if (value == null || typeof value !== 'object' || ArrayBuffer.isView(value)) return value
    if (Array.isArray(value)) return value.map(wrap)
    const object = Object.create(classes[value.__jtsType()]?.prototype ?? Object.prototype)
    object[raw] = value
    return object
  }
  const bind = fn => (...args) => wrap(fn(...args.map(unwrap)))
  function method(fn) {
    return function (...args) {
      if (!this?.[raw]) throw new TypeError('Invalid JTS receiver')
      if (!args.length) return wrap(fn(this[raw]))
      if (args.length === 1) return wrap(fn(this[raw], unwrap(args[0])))
      return wrap(fn(this[raw], ...args.map(unwrap)))
    }
  }
  for (const [path, parent, interfaces, isInterface, names, single] of rows) {
    const parts = path.split('.')
    const name = parts.pop()
    const pkg = parts.reduce((obj,k) => obj[k],api.jts)
    const statics = pkg[name]
    const construct = single ?? statics.newInstance
    const Type = class {
      constructor(...args) {
        if (!construct) throw new TypeError(path + ' has no public constructor')
        this[raw] = construct(...args.map(unwrap))
      }
    }
    Object.defineProperty(Type,'name',{ value:name, configurable:true })
    if (parent >= 0) Object.setPrototypeOf(Type.prototype,classes[parent].prototype)
    // Include Java interfaces in instanceof checks without changing the
    // single superclass chain used to look up concrete methods.
    if (isInterface) {
      const marker = Symbol(path)
      Object.defineProperty(Type,Symbol.hasInstance,{ value: object => !!object?.[marker] })
      Type.prototype[marker] = true
    }
    for (const i of interfaces) Object.assign(Type.prototype,classes[i].prototype)
    for (const [key,fn] of Object.entries(statics)) {
      Object.defineProperty(Type,key,{ value:bind(fn), configurable:true, enumerable:true })
    }
    for (const entry of names) {
      const [key, fn] = typeof entry === 'string' ? [entry, statics[entry]] : entry
      Object.defineProperty(Type.prototype,key,{ value:method(fn), configurable:true, writable:true })
    }
    classes.push(Type)
    pkg[name] = Type
  }
  for (const [name,fn] of Object.entries(api.jts.values)) api.jts.values[name] = bind(fn)
  const geometry = api.jts.geom.Geometry.prototype
  for (const key of geometryExtras) {
    Object.defineProperty(geometry,key,{ value:method((self,...args) => self[key](...args)), configurable:true, writable:true })
  }
  for (const [key,fn] of Object.entries(api)) {
    if (key === 'createSTRtree') api[key] = items => {
      const index = fn(unwrap(items))
      return { query: search => index.query(unwrap(search)) }
    }
    else if (key !== 'jts') api[key] = bind(fn)
  }
  return api
}
