import { init } from './index.js'
import { geometryTasks } from './worker-tasks.js'

let tasks
// Exercise the same typed-array imports as dense WKB with a small,
// reusable input. Keep all temporary wrappers local to the startup job.
function warmBridge(api) {
  const factory = new api.jts.geom.GeometryFactory()
  const square = new Float64Array([0,0,1,0,1,1,0,1,0,0])
  // Empirical warm-up for Chromium 151. Each small ring triggers one
  // typed-array copy through TeaVM. Recheck with test:pool:stress when
  // changing the runtime or the binding path (see POOL-STABILITY.md).
  for (let i=0;i<1024;i++) {
    if (factory.createPolygonFlat(square).getArea()!==1) throw Error('JTS worker warm-up failed')
  }
}
self.onmessage = async ({data:{id,action,payload,warmup,settings}}) => {
  try {
    let result
    const transfer = []
    switch (action) {
      case 'init': {
        const api = await init(typeof payload==='string' ? new URL(payload) : payload,settings)
        if (warmup) warmBridge(api)
        tasks = geometryTasks(api)
        break
      }
      case 'store': result = tasks.store(payload); break
      case 'release': tasks.release(payload); break
      case 'run': result = tasks.run(payload,transfer); break
      case 'batch': result = payload.map(job=>tasks.run(job,transfer)); break
      default: throw TypeError('Unknown worker action')
    }
    self.postMessage({id,result},transfer)
  } catch (error) {
    self.postMessage({id,error:{name:error.name || 'Error',message:error.message || String(error)}})
  }
}
self.onmessageerror = () => { throw Error('Invalid JTS worker message') }
