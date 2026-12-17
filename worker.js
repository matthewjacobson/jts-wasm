import { engineOptions } from './worker-options.js'
/** Start one dedicated module worker. The caller owns its lifetime. */
export async function createWorker(options = {}) {
  const { wasmURL, workerURL, onFatal, compiledModule, initialize, signal } = options
  const settings = engineOptions(options)
  const thread = workerURL
    ? new Worker(workerURL, { type:'module' })
    : new Worker(new URL('./worker-runtime.js', import.meta.url), { type:'module' })
  const pending = new Map()
  const refs = new WeakMap()
  let sequence = 0
  let closed

  function stop(error) {
    if (closed) return
    closed = error
    thread.onmessage = thread.onerror = thread.onmessageerror = null
    thread.terminate()
    for (const {reject} of pending.values()) reject(error)
    pending.clear()
  }
  function fatal(error) {
    if (closed) return
    stop(error)
    onFatal?.(error)
  }
  thread.onerror = event => fatal(new Error(event.message || 'JTS worker failed to load'))
  thread.onmessageerror = () => fatal(new Error('Could not deserialize JTS worker response'))
  thread.onmessage = ({data:{id,result,error}}) => {
    const call = pending.get(id)
    if (!call) return
    pending.delete(id)
    if (error) {
      const reason = new Error(error.message)
      reason.name = error.name
      call.reject(reason)
    } else call.resolve(result)
  }

  function request(action, payload, transfer = []) {
    return new Promise((resolve,reject)=>{
      if (closed) throw closed
      const id = ++sequence
      pending.set(id,{resolve,reject})
      try {
        const message = {id,action,payload}
        if (action==='init') {
          if (initialize) message.warmup = true
          if (settings) message.settings = settings
        }
        thread.postMessage(message,transfer)
      } catch (error) {
        pending.delete(id)
        reject(error)
      }
    })
  }
  function input(value) {
    if (value && typeof value === 'object' && 'ref' in value) {
      if (!refs.has(value)) throw TypeError('Expected a live geometry from this worker')
      return {ref:refs.get(value)}
    }
    return value
  }
  function job({a,b,...rest}) {
    return {...rest,a:input(a),b:input(b)}
  }
  // The pool can close while this worker is waiting for another engine
  // to finish warming up, or while its own initialization is in flight.
  const cancel = ()=>stop(signal.reason)
  signal?.addEventListener('abort',cancel,{once:true})
  try {
    signal?.throwIfAborted()
    // Start the module worker while the pool's shared compilation runs.
    const source = compiledModule ? await compiledModule : wasmURL?.href
    const start = ()=>request('init',source)
    await (initialize ? initialize(start) : start())
  } catch (error) {
    stop(error)
    throw error
  } finally {
    signal?.removeEventListener('abort',cancel)
  }
  return {
    async run(task,options) {
      return request('run',job(task),options?.transfer)
    },
    async batch(tasks,options) {
      return request('batch',tasks.map(job),options?.transfer)
    },
    async store(geometry,options) {
      const id = await request('store',input(geometry),options?.transfer)
      const handle = Object.freeze({ref:id})
      refs.set(handle,id)
      return handle
    },
    async release(handle) {
      const id = refs.get(handle)
      if (id === undefined) throw TypeError('Expected a live geometry from this worker')
      refs.delete(handle)
      await request('release',id)
    },
    terminate() { stop(new Error('JTS worker terminated')) }
  }
}
