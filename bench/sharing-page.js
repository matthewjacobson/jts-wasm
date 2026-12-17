import { cases, polygon, other, denseA, denseB } from './cases.js'

const now = ()=>performance.now()
const assert = (condition,message)=>{ if (!condition) throw Error(message) }
let pool, placement, features, region, inputs

function ring(wkt) {
  return wkt.slice(wkt.indexOf('((')+2,-2).split(', ').map(p=>p.split(' ').map(Number))
}
function encode(ring,offset) {
  const bytes = new Uint8Array(13+ring.length*16)
  const view = new DataView(bytes.buffer)
  view.setUint8(0,1)
  view.setUint32(1,3,true)
  view.setUint32(5,1,true)
  view.setUint32(9,ring.length,true)
  ring.forEach(([x,y],j)=>{
    view.setFloat64(13+16*j,x+offset,true)
    view.setFloat64(21+16*j,y,true)
  })
  return bytes
}
export function polygonBytes(text) {
  return encode(ring(text),0)
}

// Keep the same binary fixtures alive through every RSS snapshot. Shift the
// same lobed ring to 512 distinct positions, each overlapping the query.
export function fixtures() {
  const ordinary = ring(polygon)
  inputs = Array.from({length:512},(_,i)=>encode(ordinary,i/16))
}

export async function start(config) {
  placement = config.placement
  const begin = now()
  const {createWorkerPool} = await import('../worker-pool.js')
  pool = await createWorkerPool({size:config.size,shareModule:config.shareModule,sharedBuffers:config.sharedBuffers})
  const ready = now()-begin
  if (config.sharedBuffers!==undefined) {
    assert(pool.sharedBuffers===(config.sharedBuffers && crossOriginIsolated),'Wrong WKB storage mode')
  }
  const area = await pool.run({op:'buffer',a:'POINT (0 0)',distance:1,format:'area'})
  const first = now()-begin
  assert(Math.abs(area-3.121445152258052)<1e-10,'First buffer')
  return {ready,first}
}

export function stop() { pool.terminate() }

export async function storeFeatures() {
  region = await pool.store(other)
  const begin = now()
  features = await Promise.all(inputs.map(bytes=>pool.store(bytes,{placement})))
  return now()-begin
}

export async function releaseFeatures() {
  await Promise.all([...features,region].map(ref=>pool.release(ref)))
  features = region = undefined
}

const intersect = (a,b)=>({op:'intersection',a,b,format:'area'})
const queries = ()=>features.map(b=>intersect(region,b))
const pairs = list=>list.map((a,i)=>intersect(a,list[(i+1)%list.length]))

export async function warm(buffers=false) {
  const results = await pool.batch(buffers ? pairs(features) : queries())
  assert(results.length===512 && results.every(v=>v>0),'Warm overlay')
}

export async function measure(round,buffers=false) {
  const dense = buffers ? [] : await Promise.all([denseA,denseB].map(wkt=>pool.store(wkt)))
  const workloads = {
    query:queries(),
    pairs:pairs(features),
    ...(buffers ? {area:features.map(a=>({op:'area',a}))}
      : {dense:Array.from({length:384},()=>intersect(...dense))})
  }
  const samples = {}, answers = {}
  const names = Object.keys(workloads)
  for (let k=0;k<names.length;k++) {
    const name = names[(k+round)%names.length]
    const tasks = workloads[name]
    const expected = await pool.batch(tasks)
    assert(expected.length===tasks.length && expected.every(v=>v>0),'Invalid '+name)
    samples[name] = []
    answers[name] = expected
    for (let i=0;i<3;i++) {
      const begin = now()
      const result = await pool.batch(tasks)
      samples[name].push(now()-begin)
      assert(result.length===expected.length && result.every((v,j)=>v===expected[j]),'Incorrect '+name)
    }
  }
  await Promise.all(dense.map(ref=>pool.release(ref)))
  return {samples,answers}
}

// Both arguments use stored handles, including pairs owned by different workers.
export async function check(wkb,resize=false) {
  const inputs = new Map()
  for (const {a,b} of cases) {
    inputs.set(a,null)
    if (typeof b==='string' && b) inputs.set(b,null)
  }
  const binary = wkb && new Map(wkb)
  await Promise.all([...inputs.keys()].map(async (value,i)=>{
    let source = value
    if (binary) {
      const bytes = atob(binary.get(value))
      const data = i%2 ? new Int8Array(bytes.length+5) : new Uint8Array(bytes.length+5)
      for (let j=0;j<bytes.length;j++) data[j+3]=bytes.charCodeAt(j)
      source = data.subarray(3,-2)
    }
    inputs.set(value,await pool.store(source,{placement}))
  }))
  const jobs = cases.map(({op,a,b})=>({
    op:op==='roundtrip'?'convert':op,a:inputs.get(a),b:inputs.get(b),distance:b,format:'wkt'
  }))
  if (resize) {
    // Discard every original engine before checking all stored inputs.
    for (const size of [2,0,1,4]) await pool.resize(size)
  }
  const result = await pool.batch(jobs)
  await Promise.all([...inputs.values()].map(ref=>pool.release(ref)))
  return result.map(String)
}

async function reject(fn) {
  try { await fn() } catch { return }
  throw Error('Expected rejection')
}

// Instrument the protocol in a separate page so counters never affect timings.
export async function protocol(shareModule) {
  const {createWorkerPool} = await import('../worker-pool.js')
  const send = Worker.prototype.postMessage
  const messages = []
  let initializing = 0, maxInitializing = 0
  Worker.prototype.postMessage = function(message,...rest) {
    if (message.action==='init') {
      maxInitializing = Math.max(maxInitializing,++initializing)
      // Count the reply before the client's onmessage can resolve the
      // promise and start the next worker in a microtask.
      const receive = this.onmessage
      this.onmessage = function(event) {
        initializing--
        this.onmessage = receive
        receive.call(this,event)
      }
    }
    messages.push({worker:this,...message})
    return send.call(this,message,...rest)
  }
  let client
  try {
    client = await createWorkerPool({size:3,chunkSize:2,shareModule,
      wasmURL:new URL('/custom.wasm',location.href)})
    const init = messages.filter(m=>m.action==='init')
    assert(initializing===0 && maxInitializing===1 && init.every(m=>m.warmup),
      'Pool engines must warm one at a time '+JSON.stringify({initializing,maxInitializing,warmup:init.map(m=>m.warmup)}))
    assert(init.length===3 && init.every(m=>shareModule
      ? m.payload instanceof WebAssembly.Module && m.payload===init[0].payload
      : m.payload.endsWith('/custom.wasm')),'Wrong module distribution')
    const store = a=>client.store(a,{placement:'partitioned'})
    const origin = await store('POINT (0 0)')
    const source = {type:'Point',coordinates:[3,4]}
    const json = await store(source)
    source.coordinates[0] = 50
    const bytes = await client.run({op:'convert',a:'POINT (6 8)'})
    const binary = await store(bytes.subarray(0))
    bytes.fill(0)
    const common = await client.store('POINT (0 0)')
    const stores = messages.filter(m=>m.action==='store')
    assert(stores.length===6 && new Set(stores.slice(0,3).map(m=>m.worker)).size===3,'Placement count')
    await reject(()=>client.store('POINT EMPTY',{placement:'wrong'}))
    await reject(()=>client.run({op:'area',a:{...origin}}))
    const refs = [origin,json,binary]
    const jobs = Array.from({length:73},(_,i)=>({op:'distance',a:i%2?origin:common,b:refs[i%3]}))
    const mixed = client.batch([...jobs,{op:'area',a:common},{op:'distance',a:binary,b:origin}])
    const same = client.batch(jobs.map(()=>({op:'distance',a:origin,b:binary})))
    const release = client.release(origin)
    await reject(()=>client.run({op:'area',a:origin}))
    const actual = await mixed
    assert(actual.length===75 && actual.every((n,i)=>i<73?n===5*(i%3):n===(i===73?0:10)),'Mixed routing')
    assert((await same).every(n=>n===10),'Owner queue')
    await release
    await Promise.all([json,binary,common].map(handle=>client.release(handle)))
    assert(messages.filter(m=>m.action==='release').length===6,'Release count')
    const bad = await store('POINT (1 2)')
    await reject(()=>client.batch([{op:'invalid',a:bad},{op:'area',a:bad}]))
    assert(await client.run({op:'isValid',a:bad}),'Recovery')
    const pending = client.batch(Array(50).fill({op:'area',a:bad}))
    client.terminate()
    await reject(()=>pending)
    return {modulesSent:shareModule?init.length:0,maxInitializing,partitionedCopies:stores.length-3,replicatedCopies:3}
  } finally {
    client?.terminate()
    Worker.prototype.postMessage = send
  }
}

// Count unique input backing stores per message outside every timed run.
// This measures bytes subject to structured cloning, not allocations inside JTS.
export async function bufferProtocol(config) {
  const send = Worker.prototype.postMessage
  const stats = {}
  let phase, loading
  Worker.prototype.postMessage = function(message,...rest) {
    if (loading && message.action==='run' && message.payload.op==='area') {
      loading.push(message.payload.a.buffer)
    }
    if (phase) {
      const seen = new Set()
      const count = view=>{
        if (!ArrayBuffer.isView(view) || seen.has(view.buffer)) return
        seen.add(view.buffer)
        const kind = view.buffer instanceof ArrayBuffer ? 'copied' : 'shared'
        stats[phase][kind] += view.buffer.byteLength
      }
      if (message.action==='store') count(message.payload)
      if (message.action==='run' || message.action==='batch') {
        const jobs = message.action==='run' ? [message.payload] : message.payload
        for (const job of jobs) { count(job.a); count(job.b) }
      }
    }
    return send.call(this,message,...rest)
  }
  async function track(key,fn) {
    phase = key
    stats[key] = {copied:0,shared:0}
    try { await fn() } finally { phase = undefined }
  }
  try {
    await start(config)
    await track('store',storeFeatures)
    await track('query',()=>pool.batch(queries()))
    await track('pairs',()=>warm(true))
    await track('area',()=>pool.batch(features.map(a=>({op:'area',a}))))
    await releaseFeatures()
    const active = pool.sharedBuffers
    const key = active?'shared':'copied'
    for (const s of Object.values(stats)) assert(s[active?'copied':'shared']===0,'Unexpected backing store')
    const total = inputs.length*inputs[0].byteLength
    const width = placement==='encoded'?2:1
    assert(stats.store[key]===total && stats.query[key]===(width-1)*total,'Wrong load or query payload')
    // Adjacent encoded jobs reuse their common operand within each message.
    assert(stats.pairs[key]>=total && stats.pairs[key]<=width*total,'Wrong pair payload')
    assert(stats.area[key]===(width-1)*total,'Wrong area payload')
    await reject(()=>pool.store('POINT EMPTY',{placement:'encoded'}))
    await reject(()=>pool.store(new Uint8Array([1,2]),{placement:'encoded'}))
    const wkb = await pool.run({op:'convert',a:'POINT (3 4)'})
    const raw = active ? new Int8Array(new SharedArrayBuffer(31)) : new Int8Array(31)
    raw.set(wkb,4)
    const origin = await pool.store('POINT (0 0)',{placement:'partitioned'})
    const point = await pool.store(raw.subarray(4,25),{placement})
    raw.fill(0)
    const jobs = Array.from({length:201},()=>({op:'distance',a:origin,b:point}))
    const pending = pool.batch(jobs)
    const released = pool.release(point)
    await reject(()=>pool.run({op:'area',a:point}))
    assert((await pending).every(n=>n===5),'Mutated WKB snapshot')
    await released
    const handle = await pool.store(wkb,{placement:'replicated'})
    assert(await pool.run({op:'distance',a:origin,b:handle})===5,'Replicated WKB')
    await Promise.all([origin,handle].map(ref=>pool.release(ref)))
    // Track only the buffers sent during validation of these private handles.
    // Distinct from the 512-position fixtures and the point used above.
    const a = polygonBytes(denseA), b = polygonBytes(denseB)
    const load = async bytes=>{
      loading = []
      const ref = await pool.store(bytes,{placement:'encoded'})
      assert(loading.length===1 && loading[0]!==bytes.buffer,'Private snapshot')
      const [buffer] = loading
      loading = undefined
      return {ref,buffer}
    }
    const left = await load(a)
    const queued = pool.batch(Array(41).fill(intersect(left.ref,b)))
    const releasing = pool.release(left.ref)
    const right = await load(b)
    assert(left.buffer!==right.buffer,'Reused an active snapshot')
    assert((await queued).every(n=>Math.abs(n-20866.73102180039)<1e-7),'Pending overlay changed')
    await releasing
    const reused = await load(b)
    assert((left.buffer===reused.buffer)===active,'Unexpected snapshot reuse')
    assert(Math.abs(await pool.run(intersect(reused.ref,right.ref))-31516.45302421678)<1e-7,
      'Reused snapshot has stale bytes')
    const failed = pool.batch([{op:'invalid',a:reused.ref},...Array(32).fill(intersect(reused.ref,a))])
    const discarded = pool.release(reused.ref)
    await reject(()=>failed)
    await discarded
    const next = await load(a)
    assert(next.buffer!==reused.buffer,'Reused a snapshot after a failed batch')
    await Promise.all([next.ref,right.ref].map(ref=>pool.release(ref)))
    const encoded = await pool.store(wkb,{placement:'encoded'})
    const pendingArea = pool.run({op:'area',a:encoded})
    pool.terminate()
    await reject(()=>pendingArea)
    return {active,stats}
  } finally {
    Worker.prototype.postMessage = send
    pool?.terminate()
  }
}

// Exercise actual worker turnover and encoded ownership outside timing runs.
export async function lifecycle(shareModule) {
  const {createWorkerPool} = await import('../worker-pool.js')
  const send = Worker.prototype.postMessage
  const stop = Worker.prototype.terminate
  const started = new Set(), stopped = new Set(), modules = new Set()
  let block
  Worker.prototype.postMessage = function(message,...rest) {
    if (message.action==='init') {
      started.add(this)
      if (shareModule) modules.add(message.payload)
      if (block) return block()
    }
    return send.call(this,message,...rest)
  }
  Worker.prototype.terminate = function() {
    stopped.add(this)
    return stop.call(this)
  }
  let client
  try {
    client = await createWorkerPool({size:3,shareModule,sharedBuffers:true,chunkSize:1})
    for (const size of [-1,1.5,NaN,33]) await reject(()=>client.resize(size))
    const data = polygonBytes(denseA)
    const loading = client.store(data,{placement:'encoded'})
    await reject(()=>client.resize(1))
    const a = await loading
    data.fill(0)
    const b = await client.store(polygonBytes(denseB),{placement:'encoded'})
    const batch = ()=>client.batch(Array(19).fill(intersect(a,b)))
    const verify = values=>assert(values.length===19 && values.every(x=>Math.abs(x-20866.73102180039)<1e-7),
      'Changed intersection after resize')
    const pending = batch()
    await reject(()=>client.resize(1))
    verify(await pending)
    for (const placement of ['partitioned','replicated']) {
      const pinned = await client.store(polygon,{placement})
      await reject(()=>client.resize(0))
      await reject(()=>client.resize(4))
      assert(client.size===3 && await client.run({op:'area',a:pinned})>0,'Pinned handle lost')
      const releasing = client.release(pinned)
      await reject(()=>client.resize(1))
      await releasing
    }
    const extra = await client.store(polygonBytes(polygon),{placement:'encoded'})
    for (const size of [1,4,0,2,1,3]) {
      const previous = client.size
      const changing = client.resize(size)
      if (size>previous) {
        await reject(()=>client.resize(1))
        await reject(batch)
      }
      await changing
      assert(client.size===size && started.size-stopped.size===size,'Wrong engine count')
      if (!size) {
        await reject(batch)
        await reject(()=>client.store(polygon))
        await client.release(extra)
      } else verify(await batch())
    }
    await Promise.all([client.release(a),client.release(b)])
    await reject(batch)
    if (shareModule) assert(modules.size===1,'Recompiled on resize')
    // Hold an init request so termination happens during startup.
    let entered
    const waiting = new Promise(resolve=>{ entered = resolve })
    block = entered
    const growing = client.resize(4)
    await waiting
    client.terminate()
    await reject(()=>growing)
    await reject(()=>client.resize(1))
    block = undefined
    client = await createWorkerPool({size:1,shareModule})
    block = ()=>{ throw Error('Simulated worker initialization failure') }
    await reject(()=>client.resize(2))
    await reject(()=>client.run({op:'area',a:polygon}))
    assert([...started].every(worker=>stopped.has(worker)),'Worker outlived pool')
    return {started:started.size,stopped:stopped.size}
  } finally {
    client?.terminate()
    Worker.prototype.postMessage = send
    Worker.prototype.terminate = stop
  }
}
