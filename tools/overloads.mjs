// Embedded in the generated ES module. Try signatures without invoking Java
// methods speculatively, since many JTS operations mutate their arguments.
function accepts(type, value) {
  switch (type) {
    case 'boolean': return typeof value === 'boolean'
    case 'java.lang.String': return typeof value === 'string'
    case 'int': return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
    case 'long': return typeof value === 'bigint'
    case 'char': return Number.isInteger(value) && value >= 0 && value <= 65535
    case 'byte': return Number.isInteger(value) && value >= -128 && value <= 127
    case 'float':
    case 'double': return typeof value === 'number'
    case 'double[]': return value instanceof Float64Array
    case 'float[]': return value instanceof Float32Array
    case 'int[]': return value instanceof Int32Array
    case 'byte[]': return value instanceof Int8Array || value instanceof Uint8Array
  }
  if (type < 0) {
    if (!Array.isArray(value)) return false
    for (const item of value) if (!accepts(-type, item)) return false
    return true
  }
  return typeof value?.__jtsIs === 'function' && value.__jtsIs(type)
}

function overload(name, choices) {
  return (...args) => {
    const matches = []
    for (let i = 0; i < choices.length; i++) {
      const types = choices[i][2]
      if (types.length === args.length && types.every((t,k) => accepts(t, args[k]))) matches.push(i)
    }
    if (!matches.length) throw error('No matching')
    const match = matches.length === 1 ? matches[0] :
      matches.find(i => matches.every(j => i === j || choices[i][3].includes(j)))
    if (match === undefined) throw error('Ambiguous')
    const [fn,,types] = choices[match]
    for (let i = 0; i < types.length; i++) {
      if (types[i] === 'byte[]' && args[i] instanceof Uint8Array) {
        const bytes = args[i]
        args[i] = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      }
    }
    return fn(...args)
  }

  function error(reason) {
    const alternatives = choices.map(c => c[1])
    return Object.assign(new TypeError(reason + ' overload for ' + name + '. Explicit alternatives: ' +
      alternatives.join(', ')), {
      code: reason === 'Ambiguous' ? 'AMBIGUOUS_OVERLOAD' : 'NO_MATCHING_OVERLOAD',
      method: name, alternatives
    })
  }
}
