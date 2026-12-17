import { profile } from './profile.js'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { setImmediate } from 'node:timers/promises'

export const engines = ['teavm', 'wasmts', 'jsts']

// Use the published browser bundles. Only the benchmark subprocess needs globals.
async function loadWasmTS() {
  // Give the Graal loader access to its existing Node fs path in an ESM process.
  globalThis.__filename = fileURLToPath(import.meta.resolve('@wcohen/wasmts'))
  globalThis.require = createRequire(import.meta.url)
  try {
    await import('@wcohen/wasmts')
    const deadline = performance.now() + 15000
    while (!globalThis.wasmts?.io?.WKTWriter) {
      if (performance.now() > deadline) throw new Error('WasmTS initialization timed out')
      await setImmediate()
    }
    return globalThis.wasmts
  } finally {
    delete globalThis.require
    delete globalThis.__filename
  }
}

export async function loadEngine(name) {
  if (['teavm','auto','native','curated'].includes(name)) {
    const build = name === 'teavm' ? profile : name
    const { init } = await import(build ? '../target/' + build + '/index.js' : 'jts-wasm')
    const { read, jts } = await init()
    return { read, jts, write: a => a.write(), area: a => a.area(), fix: a => a.fix() }
  }
  let reader, writer, fix
  if (name === 'wasmts') {
    const api = await loadWasmTS()
    reader = api.io.WKTReader.create0()
    writer = api.io.WKTWriter.create0()
    fix = a => api.geom.util.GeometryFixer.fix(a)
  } else if (name === 'jsts') {
    await import('jsts/dist/jsts.min.js')
    reader = new globalThis.jsts.io.WKTReader()
    writer = new globalThis.jsts.io.WKTWriter()
  } else throw new Error('Unknown engine: ' + name)
  return {
    read: text => reader.read(text), write: a => writer.write(a),
    area: a => a.getArea(), fix
  }
}
