import { createWorker, type GeometryTask } from 'jts-wasm/worker'
import { init, type EngineOptions } from 'jts-wasm'

async function modes(url: URL, module: WebAssembly.Module) {
  const options: EngineOptions = {overlay:'ng'}
  await init(options)
  await init(url, options)
  await init(module, {overlay:'default'})
  await init(undefined, options)
  await init(module)
  await createWorker(options)
  // @ts-expect-error Unknown algorithm.
  await init({overlay:'invalid'})
  // @ts-expect-error Numerical overrides require the experimental package.
  await init({robustOrientation:true})
  // @ts-expect-error Invalid mode on workers.
  await createWorker({overlay:true})
}

async function example() {
  const worker = await createWorker()
  // @ts-expect-error Numerical overrides require the experimental package.
  await createWorker({robustOrientation:true,robustArea:true,robustIntersection:true,robustGrid:true})
  const ref = await worker.store('POINT (0 0)')
  const [area, valid, text, bytes, xy] = await worker.batch([
    {op:'area',a:ref},
    {op:'isValid',a:ref},
    {op:'buffer',a:ref,distance:1,format:'wkt'},
    {op:'convert',a:ref},
    {op:'convert',a:ref,format:'xy'}
  ])
  const results: [number,boolean,string,Uint8Array,Float64Array] = [area,valid,text,bytes,xy]
  const data = await worker.run({op:'intersection',a:bytes,b:ref,precisionScale:10})
  // @ts-expect-error Adaptive overlay requires the experimental package.
  const checked: number = await worker.run({op:'union',a:bytes,b:bytes,format:'area',robustOverlay:true})
  const n: number = await worker.run({op:'area',a:data},{transfer:[data.buffer]})
  const task: GeometryTask = {op:'convert',a:{type:'Point',coordinates:[1,2]},format:'geojson'}
  await worker.run(task)
  // @ts-expect-error Buffer distance is required.
  await worker.run({op:'buffer',a:ref})
  // @ts-expect-error A predicate returns a boolean.
  const wrong: number = await worker.run({op:'contains',a:ref,b:text})
  // @ts-expect-error Only worker-owned geometry handles can be released.
  await worker.release({ref:1})
  await worker.release(ref)
  worker.terminate()
  return {results,n}
}
