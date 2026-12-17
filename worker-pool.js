import { engineOptions } from './worker-options.js'
import { createWorker } from './worker.js'

async function compileEngine(url = new URL('./target/engine/target/wasm/jts.wasm',import.meta.url)) {
  const response = await fetch(url)
  if (!response.ok) throw Error('Could not load JTS Wasm (HTTP '+response.status+')')
  // Use the same compile options as the TeaVM loader, including JS strings.
  return WebAssembly.compileStreaming(response,{builtins:['js-string']})
}

/** Run independent operations across dedicated JTS engines. */
export async function createWorkerPool(options = {}) {
  const {size:initialSize=2,chunkSize,workerURL,wasmURL,shareModule=initialSize>1,sharedBuffers=false} = options
  let size = initialSize
  const settings = engineOptions(options)
  if (!Number.isSafeInteger(size) || size<1 || size>32)
    throw RangeError('Pool size must be an integer from 1 to 32')
  if (chunkSize!==undefined && (!Number.isSafeInteger(chunkSize) || chunkSize<1))
    throw RangeError('chunkSize must be a positive integer')

  const sharing = sharedBuffers===true && globalThis.crossOriginIsolated===true &&
    typeof SharedArrayBuffer==='function'

  // Recycle only private snapshots whose last reader has finished. A custom
  // worker might keep a view after responding, so exclude it from reuse.
  const spare = new Map()
  let spareBytes = 0
  function recycle(input) {
    if (!sharing || workerURL || closed || !(input instanceof Uint8Array) ||
        input.byteLength<4096 || spareBytes+input.byteLength>16*1024*1024) return
    if (!spare.has(input.byteLength)) spare.set(input.byteLength,[])
    spare.get(input.byteLength).push(input)
    spareBytes += input.byteLength
  }

  // Never publish caller-owned storage. Copy only the input view and finish
  // writing before sending it. While in use, each snapshot is read-only.
  function snapshotWKB(input) {
    if (!sharing) return new Uint8Array(input)
    const available = spare.get(input.byteLength)
    const snapshot = available ? available.pop() : new Uint8Array(new SharedArrayBuffer(input.byteLength))
    if (available) {
      spareBytes -= snapshot.byteLength
      if (!available.length) spare.delete(input.byteLength)
    }
    snapshot.set(input)
    return snapshot
  }

  const workers = []
  const idle = new Set()
  const pending = new Set()
  const queue = new Set()
  let handles = new WeakMap()
  let nextOwner = 0
  let nextReader = 0
  let closed
  let resizing = false
  let mutations = 0
  let parsed = 0
  const startup = new AbortController()
  let compiledModule

  function stop(reason) {
    if (closed) return
    closed = reason
    startup.abort(reason)
    compiledModule = undefined
    for (const worker of workers) worker?.terminate()
    workers.length = 0
    size = 0
    for (const request of pending) request.reject(reason)
    pending.clear()
    queue.clear()
    idle.clear()
    spare.clear()
    handles = new WeakMap()
  }
  function checkOpen() {
    if (closed) throw closed
  }

  function checkActive() {
    checkOpen()
    if (resizing) throw Error('JTS worker pool is resizing')
    if (!size) throw Error('JTS worker pool is suspended. Resize to a positive size first')
  }

  // Keep the compiled module across changes in pool size. Start scripts
  // concurrently, but serialize each new engine's first use of the bridge.
  async function grow(target) {
    let ready = Promise.resolve()
    function initialize(start) {
      ready = ready.then(()=>{
        checkOpen()
        return start()
      })
      return ready
    }
    try {
      if (shareModule) compiledModule ??= compileEngine(wasmURL)
      const first = workers.length
      const starts = Array.from({length:target-first},async (_,offset)=>{
        const worker = await createWorker({...settings,workerURL,wasmURL,onFatal:stop,compiledModule,
          signal:startup.signal,initialize:target>1 ? initialize : undefined})
        if (closed) worker.terminate()
        else {
          workers[first+offset] = worker
          idle.add(first+offset)
        }
      })
      await Promise.all([compiledModule,...starts])
      checkOpen()
    } catch (error) {
      stop(error)
      throw error
    }
  }
  await grow(size)

  async function resize(target) {
    checkOpen()
    if (!Number.isSafeInteger(target) || target<0 || target>32)
      throw RangeError('Resize target must be an integer from 0 to 32')
    // A rejected batch may still have sibling chunks running. Check idle
    // workers as well as promises, including direct store/release messages.
    if (resizing || pending.size || mutations || idle.size!==size)
      throw Error('Wait for an idle JTS worker pool before resizing')
    if (target===size) return
    if (parsed) throw Error('Release partitioned and replicated handles before resizing')
    resizing = true
    try {
      if (target>size) await grow(target)
      else {
        while (workers.length>target) {
          idle.delete(workers.length-1)
          workers.pop().terminate()
        }
        spare.clear()
        spareBytes = 0
      }
      checkOpen()
      size = target
    } finally {
      resizing = false
    }
  }

  // At most one computation message per worker is outstanding. Faster workers
  // can pick up more chunks. A request leaves the queue when fully dispatched.
  function pump() {
    for (const i of idle) {
      for (const request of queue) {
        // A task using a partitioned handle must run where it was parsed.
        // Other workers can still take unrestricted work or later requests.
        const group = request.groups.get(i) ?? request.groups.get(undefined)
        if (!group) continue
        const indices = group.indices.slice(group.next,group.next+request.width)
        group.next += indices.length
        if (group.next===group.indices.length) request.groups.delete(group.owner)
        if (!request.groups.size) queue.delete(request)
        idle.delete(i)
        dispatch(i,request,indices)
        break
      }
    }
  }
  function local(value,i) {
    const entry = handles.get(value)
    if (!entry) return value
    // A different owner or a bytes-only handle needs the original input.
    // Re-encoding from the geometry could lose Z, M or SRID.
    return entry.copies[i] ?? entry.input
  }
  async function dispatch(i,request,indices) {
    try {
      const jobs = indices.map(index=>{
        const {a,b,...job} = request.tasks[index]
        return {...job,a:local(a,i),b:local(b,i)}
      })
      const values = request.single
        ? [await workers[i].run(jobs[0],request.options)]
        : await workers[i].batch(jobs)
      if (!pending.has(request)) return
      for (let k=0;k<values.length;k++) request.results[indices[k]]=values[k]
      request.completed += values.length
      if (request.completed===request.tasks.length) {
        pending.delete(request)
        request.resolve(request.single ? request.results[0] : request.results)
      }
    } catch (error) {
      pending.delete(request)
      queue.delete(request)
      request.reject(error)
    } finally {
      if (!closed) {
        idle.add(i)
        pump()
      }
    }
  }
  function live(value) {
    const entry = handles.get(value)
    if (!entry || entry.released) throw TypeError('Expected a live geometry from this pool')
    return entry
  }
  function submit(tasks,single,options) {
    checkActive()
    if (!Array.isArray(tasks)) throw TypeError('Expected an array of geometry tasks')
    if (!tasks.length) return Promise.resolve([])
    const used = new Set()
    const groups = new Map()
    const snapshot = Array.from(tasks,(task,index)=>{
      const copy = {...task}
      let owner
      for (const value of [copy.a,copy.b]) {
        if (value && typeof value==='object' && 'ref' in value) {
          const entry = live(value)
          owner ??= entry.owner
          used.add(entry)
        }
      }
      if (!groups.has(owner)) groups.set(owner,{owner,indices:[],next:0})
      groups.get(owner).indices.push(index)
      return copy
    })
    // Aim for four chunks per worker. Smaller messages help balance expensive
    // jobs, but sending a message for each cheap predicate limits throughput.
    const share = Math.ceil(tasks.length/size)
    const limit = chunkSize ?? Math.min(32,Math.max(8,Math.ceil(share/4)))
    const request = {tasks:snapshot,single,options,completed:0,groups,
      width:Math.min(limit,share),results:new Array(tasks.length)}
    const done = new Promise((resolve,reject)=>{
      request.resolve = resolve
      request.reject = reject
    })
    for (const entry of used) entry.users.add(done)
    const cleanup = ()=>{ for (const entry of used) entry.users.delete(done) }
    done.then(cleanup,()=>{
      // A sibling chunk might still be reading after the first error.
      for (const entry of used) entry.discard = true
      cleanup()
    })
    pending.add(request)
    queue.add(request)
    pump()
    return done
  }

  async function storeHandle(input,{placement='replicated'}={}) {
    const copies = []
    const binary = input instanceof Uint8Array || input instanceof Int8Array
    let owner, snapshot
    if (placement==='partitioned') {
      owner = nextOwner++ % size
      snapshot = binary ? snapshotWKB(input) : structuredClone(input)
      copies[owner] = await workers[owner].store(snapshot)
    } else if (placement==='encoded') {
      if (!binary) throw TypeError('Encoded placement requires WKB bytes')
      snapshot = snapshotWKB(input)
      // Check readability now, without retaining a parsed geometry or
      // reserving a particular worker for future uses of the handle.
      await workers[nextReader++ % size].run({op:'area',a:snapshot})
    } else if (placement==='replicated') {
      const source = sharing && binary ? snapshotWKB(input) : input
      const results = await Promise.allSettled(workers.map(worker=>worker.store(source)))
      const failed = results.find(r=>r.status==='rejected')
      if (failed) {
        await Promise.allSettled(results.map((r,i)=>r.status==='fulfilled' && workers[i].release(r.value)))
        throw failed.reason
      }
      results.forEach((r,i)=>copies[i]=r.value)
    } else {
      throw TypeError('Expected replicated, partitioned or encoded placement')
    }
    checkOpen()
    const handle = Object.freeze({ref:'pool'})
    if (copies.length) parsed++
    handles.set(handle,{copies,owner,input:snapshot,users:new Set(),released:false})
    return handle
  }
  async function releaseHandle(handle) {
    checkOpen()
    const entry = live(handle)
    entry.released = true
    // Invalidate immediately for new calls, but let previously queued
    // chunks resolve this handle before deleting any worker's copy.
    await Promise.allSettled(entry.users)
    checkOpen()
    handles.delete(handle)
    await Promise.all(entry.copies.map((copy,i)=>workers[i].release(copy)))
    if (entry.copies.length) parsed--
    if (!entry.discard && size) recycle(entry.input)
  }

  return {
    get size() { return size },
    resize,
    sharedBuffers:sharing,
    async run(task,options) { return submit([task],true,options) },
    async batch(tasks) { return submit(tasks,false) },
    async store(input,options) {
      checkActive()
      mutations++
      try { return await storeHandle(input,options) }
      finally { mutations-- }
    },
    async release(handle) {
      mutations++
      try { await releaseHandle(handle) }
      finally { mutations-- }
    },
    terminate() { stop(new Error('JTS worker pool terminated')) }
  }
}
