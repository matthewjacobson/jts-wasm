import { cases, polygon, other, points, denseA, denseB } from './cases.js'

const experimental=globalThis.testExperimental===true
const overrides={robustOrientation:true,robustArea:true,robustIntersection:true,robustGrid:true}
const now = () => performance.now()
const assert = (value,reason)=>{ if (!value) throw Error(reason) }
let client, mode, refs
export async function start(kind,chunkSize) {
  mode = kind
  const localTasks = mode==='main' && await import('../worker-tasks.js')
  const start = now()
  if (mode.startsWith('pool-')) {
    const {createWorkerPool} = await import('../worker-pool.js')
    client = await createWorkerPool({size:Number(mode.slice(5)),chunkSize})
  } else if (mode==='worker') {
    const {createWorker} = await import('../worker.js')
    client = await createWorker()
  } else {
    const {init} = await import('../index.js')
    const local = localTasks.geometryTasks(await init())
    client = {
      run:job=>local.run(job), batch:jobs=>jobs.map(job=>local.run(job)),
      store:value=>({ref:local.store(value)}), release:handle=>local.release(handle.ref)
    }
  }
  const ready = now()-start
  const area = await client.run({op:'buffer',a:'POINT (0 0)',distance:1,format:'area'})
  const first = now()-start
  assert(Math.abs(area-3.121445152258052)<1e-10,'Wrong first result')
  return {ready,first}
}

async function rejected(fn,pattern) {
  try { await fn() }
  catch (error) {
    if (!pattern || pattern.test(error.message)) return
    throw error
  }
  throw Error('Expected request to fail')
}

const fixedCrossing={op:'intersection',format:'xy',precisionScale:1e4,
  a:'LINESTRING (999999999999990 0,1000000000000010 0)',
  b:'LINESTRING (1000000000000000 -2,1000000000000000 2)'}
const gridHit=xy=>xy.length===2 && xy[0]===1e15 && xy[1]===0
const crossing={op:'intersection',format:'xy',a:'LINESTRING (0 0,1e120 1e120)',b:'LINESTRING (0 1e120,1e120 0)'}
const midpoint=xy=>xy.length===2 && xy[0]===5e119 && xy[1]===5e119
const thinArea={op:'area',a:'POLYGON ((0 0,1e16 10000000000000002,10000000000000002 10000000000000004,0 0))'}
const tinyHull={op:'convexHull',a:'LINESTRING (0 0,1e-300 0,0 1e-300)',format:'geojson'}

export async function check() {
  const jobs = cases.map(({op,a,b})=>({
    op:op==='roundtrip' ? 'convert' : op, a, b, distance:b, format:'wkt'
  }))
  const actual = (await client.batch(jobs)).map(String)
  assert(actual.length===cases.length,'Missing results')
  const extremes = await client.run({
    op:'convert',a:'POINT (-31396310800347230 5.37681456e-315)',format:'xy'
  })
  assert(extremes[0]===-31396310800347230 && extremes[1]===5.37681456e-315,'WKT decimal precision')
  if (mode==='worker') {
    const {createWorker} = await import('../worker.js')
    const [a,b] = await Promise.all([client.store(polygon),client.store(other)])
    const point = {type:'Point',coordinates:[3,4]}
    const wkb = await client.run({op:'convert',a:point})
    assert(wkb instanceof Uint8Array && wkb.length===21,'WKB output')
    const xy = await client.run({op:'convert',a:wkb,format:'xy'})
    assert(xy instanceof Float64Array && xy[0]===3 && xy[1]===4 && wkb.length===21,'Copy input')
    const json = await client.run({op:'convert',a:wkb,format:'geojson'},{transfer:[wkb.buffer]})
    assert(wkb.byteLength===0 && JSON.stringify(json)===JSON.stringify(point),'Transfer input')
    const [hit,area,bytes] = await client.batch([
      {op:'intersects',a,b},{op:'intersection',a,b,format:'area'},{op:'intersection',a,b}
    ])
    assert(hit && area>0 && await client.run({op:'area',a:bytes})===area,'Remote overlay')
    const square = 'POLYGON ((0 0,4 0,4 4,0 4,0 0))'
    const offset = 'POLYGON ((2 0,6 0,6 4,2 4,2 0))'
    const more = await client.batch([
      {op:'contains',a:square,b:'POINT (2 2)'},
      {op:'length',a:square},
      {op:'distance',a:point,b:'POINT (0 0)'},
      {op:'convexHull',a:square,format:'area'},
      {op:'difference',a:square,b:offset,format:'area'},
      {op:'symDifference',a:square,b:offset,format:'area'}
    ])
    assert(JSON.stringify(more)==='[true,16,5,16,8,16]','Additional worker operations')
    await rejected(()=>client.run({op:'area',a:'NOT WKT'}))
    await rejected(()=>client.batch([{op:'area',a},{op:'unknown',a}]),/Unknown/)
    await rejected(()=>client.run({op:'area',a:()=>{}}))
    if(!experimental)await rejected(()=>createWorker(overrides),/experimental/)
    const second = await createWorker(experimental?overrides:{})
    try {
      if(experimental)assert(gridHit(await second.run(fixedCrossing)) && !gridHit(await client.run(fixedCrossing)),'Worker grid isolation')
      await rejected(()=>second.run({...fixedCrossing,precisionScale:0}),/precisionScale/)
      const rect={a:'POLYGON ((0 0,4 0,4 4,0 4,0 0))',b:'POLYGON ((1.8 0,5.8 0,5.8 4,1.8 4,1.8 0))',
        format:'area',precisionScale:-1}
      if(experimental)assert(await second.run({...rect,op:'intersection',robustOverlay:true})===8,'Local fixed overlay in worker')
      await rejected(()=>second.run({...fixedCrossing,robustOverlay:true}),experimental?/Polygon/:/experimental/)
      const results=await second.batch(['intersection','union','difference','symDifference'].map(op=>({...rect,op})))
      assert(JSON.stringify(results)==='[8,24,8,16]','Explicit spacing in worker overlays')
      if(experimental)assert(midpoint(await second.run(crossing)) && !midpoint(await client.run(crossing)),'Worker intersection isolation')
      if(experimental)assert(await second.run(thinArea)===2 && await client.run(thinArea)===0,'Worker area isolation')
      if(experimental)assert((await second.run(tinyHull)).type==='Polygon','Robust orientation in worker')
      if(experimental)assert((await client.run(tinyHull)).type==='LineString','Default orientation in worker')
      const foreign = await second.store(point)
      await rejected(()=>client.run({op:'area',a:foreign}),/live geometry/)
      await rejected(()=>second.release(a),/live geometry/)
      const pending = second.run({op:'area',a:foreign})
      second.terminate()
      await rejected(()=>pending,/terminated/)
      await rejected(()=>second.run({op:'area',a:point}),/terminated/)
    } finally { second.terminate() }
    await client.release(a)
    await rejected(()=>client.run({op:'area',a}),/live geometry/)
    await rejected(()=>client.release(a),/live geometry/)
    assert(await client.run({op:'area',a:b})>0,'Error recovery')
    await client.release(b)
    await rejected(()=>createWorker({wasmURL:new URL('/missing.wasm',location.href)}))
  }
  return actual
}

export function stop() {
  client.terminate?.()
  client = undefined
}

export async function retain(count) {
  const bytes = await client.run({op:'convert',a:polygon})
  refs = await Promise.all(Array.from({length:count},()=>client.store(bytes)))
  const areas = await client.batch(refs.map(a=>({op:'area',a})))
  assert(areas.length===count && areas.every(v=>v>0),'Invalid retained results')
}
export async function release() {
  await Promise.all(refs.map(ref=>client.release(ref)))
  refs = undefined
}

async function measure(fn,duration) {
  const start = now()
  let n=0,elapsed=0
  do {
    const result = fn()
    const value = mode==='worker' ? await result : result
    if (!(typeof value==='number' ? value>0 : value.length>0)) throw Error('Invalid benchmark result')
    n++
    elapsed = now()-start
  } while (elapsed<duration)
  return {ms:elapsed/n,n}
}

export async function performanceJobs(round) {
  const [a,b,left,right] = await Promise.all([polygon,other,denseA,denseB].map(v=>client.store(v)))
  const probes = await Promise.all(points.map(p=>client.store(p)))
  const [x,y] = await client.batch([{op:'convert',a:left},{op:'convert',a:right}])
  const job = {op:'intersection',a,b,format:'area'}
  const dense = {...job,a:left,b:right}
  const tests = probes.map(b=>({op:'intersects',a,b}))
  const overlaps = Array(32).fill(job)
  const bytes = {op:'intersection',a:x,b:y}
  const jobs = {
    'Area':()=>client.run({op:'area',a}),
    'Intersection':()=>client.run(job),
    'Dense intersection':()=>client.run(dense),
    'Batch 32 intersections':()=>client.batch(overlaps),
    'Batch 256 predicates':()=>client.batch(tests),
    'Dense WKB':()=>client.run(bytes),
    'Dense WKT':()=>client.run({op:'intersection',a:denseA,b:denseB,format:'wkt'})
  }
  if (mode==='worker') jobs['Dense WKB transfer + copy'] = ()=>{
    // Keep a reusable source for the next iteration. Copies are timed.
    const a=x.slice(), b=y.slice()
    return client.run({op:'intersection',a,b},{transfer:[a.buffer,b.buffer]})
  }
  const answers = await client.batch([job,dense,bytes])
  assert(answers[0]>0 && answers[1]===await client.run({op:'area',a:answers[2]}),'Wrong overlay')
  const entries = Object.entries(jobs)
  const samples = {}
  for (let i=0;i<entries.length;i++) {
    const [key,fn] = entries[(i+2*round)%entries.length]
    await measure(fn,160)
    samples[key]=[]
    for(let j=0;j<5;j++) samples[key].push(await measure(fn,65))
  }
  for (const ref of [a,b,...probes]) await client.release(ref)
  refs = [left,right]
  return samples
}

// Schedule a fixed, application-level workload. Input comes from outside the
// renderer, including while synchronous geometry code blocks its event loop.
export function planUI(count,minDuration=0) {
  const [a,b] = refs
  const jobs = Array.from({length:count},()=>({op:'intersection',a,b,format:'area'}))
  const frames=[],input=[]
  const indicator = document.querySelector('output')
  let frameID
  const draw = ()=>{
    frames.push(now())
    indicator.style.transform='translateX('+(frames.length%100)+'px)'
    frameID=requestAnimationFrame(draw)
  }
  const onInput = e=>{
    input.push({at:e.timeStamp,delay:now()-e.timeStamp})
    indicator.textContent=String(input.length)
  }
  window.addEventListener('pointerdown',onInput)
  frameID=requestAnimationFrame(draw)
  const scheduled = now()+150
  window.uiResult = new Promise((resolve,reject)=>{
    setTimeout(async ()=>{
      const start = now()
      try {
        let result, end, batches=0, area
        do {
          result = await client.batch(jobs)
          end = now()
          batches++
          area ??= result[0]
          assert(result.length===count && result.every(r=>r>0 && r===area),'Wrong UI result')
        } while (end-start<minDuration)
        setTimeout(()=>{
          cancelAnimationFrame(frameID)
          window.removeEventListener('pointerdown',onInput)
          const gaps = frames.slice(1).map((t,i)=>t-frames[i])
          resolve({count,batches,start,end,ms:end-start,frames:frames.filter(t=>t>=start&&t<end).length,
            maxGap:Math.max(...gaps),input,area:result[0]})
        },150)
      } catch(error) { reject(error) }
    },150)
  })
  return performance.timeOrigin+scheduled
}

export async function poolJobs(round, memoryOnly=false) {
  const [a,b,left,right] = await Promise.all([polygon,other,denseA,denseB].map(v=>client.store(v)))
  refs = [left,right]
  const intersection = (a,b)=>({op:'intersection',a,b,format:'area'})
  const dense = Array.from({length:384},()=>intersection(left,right))
  if (memoryOnly) {
    await client.batch(dense)
    await Promise.all([a,b].map(ref=>client.release(ref)))
    return
  }
  const probes = await Promise.all(points.map(p=>client.store(p)))
  const [x,y] = await client.batch([{op:'convert',a},{op:'convert',a:b}])
  const tests = {
    dense,
    ordinary:Array.from({length:1024},()=>intersection(a,b)),
    predicates:Array.from({length:4096},(_,i)=>({op:'intersects',a,b:probes[i%probes.length]})),
    // Independent backing buffers force a real copy per input, even in a single message.
    wkb:Array.from({length:256},()=>({op:'intersection',a:x.slice(),b:y.slice()}))
  }
  const samples = {}
  const names = Object.keys(tests)
  for (let k=0;k<names.length;k++) {
    const name = names[(k+round)%names.length]
    const tasks = tests[name]
    const expected = await client.batch(tasks)
    assert(expected.length===tasks.length,'Missing warmup results')
    if (name==='predicates') assert(expected.some(Boolean) && expected.includes(false),'Predicate mix')
    else if (name==='wkb') assert(expected[0].byteLength>0,'Empty WKB')
    else assert(expected.every(v=>v>0),'Invalid area')
    samples[name]=[]
    for (let i=0;i<3;i++) {
      const start = now()
      const results = await client.batch(tasks)
      samples[name].push({ms:now()-start,n:tasks.length})
      assert(results.length===tasks.length && results.every((v,j)=>name==='wkb'
        ? v.byteLength===expected[j].byteLength : v===expected[j]),'Mismatched '+name)
    }
  }
  await Promise.all([a,b,...probes].map(ref=>client.release(ref)))
  return samples
}

export async function checkPool() {
  const {createWorkerPool} = await import('../worker-pool.js')
  for (const size of [0,-1,1.5,33]) await rejected(()=>createWorkerPool({size}),/size/)
  await rejected(()=>createWorkerPool({chunkSize:0}),/chunkSize/)
  await rejected(()=>createWorkerPool({wasmURL:new URL('/missing.wasm',location.href)}))
  // A failure inside the serialized init queue must reject the pool, too.
  await rejected(()=>createWorkerPool({size:3,shareModule:false,wasmURL:new URL('/missing.wasm',location.href)}))
  if(!experimental)await rejected(()=>createWorkerPool(overrides),/experimental/)
  const pool = await createWorkerPool({size:2,chunkSize:2,...experimental?overrides:{}})
  try {
    await pool.resize(0)
    await pool.resize(2)
    const shell='POLYGON ((0 0,4 0,4 4,0 4,0 0))'
    if(experimental){
      assert(await pool.run({op:'union',a:shell,b:shell,format:'area',robustOverlay:true})===16,'Adaptive overlay after pool restart')
      assert((await pool.batch(Array(8).fill(fixedCrossing))).every(gridHit),'Robust grid after pool restart')
      assert((await pool.batch(Array(8).fill(crossing))).every(midpoint),'Robust intersection after pool restart')
      const areas=await pool.batch(Array(8).fill(thinArea))
      assert(areas.every(a=>a===2),'Robust area after pool restart')
      const hulls=await pool.batch(Array(8).fill(tinyHull))
      assert(hulls.every(g=>g.type==='Polygon'),'Robust orientation after pool restart')
    }else{
      await rejected(()=>pool.run({op:'union',a:shell,b:shell,robustOverlay:true}),/experimental/)
      assert(await pool.run({op:'union',a:shell,b:shell,format:'area',precisionScale:10})===16,'Fixed overlay after pool restart')
    }
    assert(pool.size===2 && (await pool.batch([])).length===0,'Pool configuration')
    const a = await pool.store('POINT (0 0)')
    const b = await pool.store('POINT (3 4)')
    await rejected(()=>pool.store('BAD WKT'))
    await rejected(()=>client.run({op:'area',a}),/live geometry/)
    const foreign = await client.store(polygon)
    await rejected(()=>pool.run({op:'area',a:foreign}),/live geometry/)
    await rejected(()=>pool.release(foreign),/live geometry/)
    await client.release(foreign)
    const [distance,bytes,xy,text,valid] = await pool.batch([
      {op:'distance',a,b},{op:'convert',a:b},{op:'convert',a:b,format:'xy'},
      {op:'convert',a,format:'wkt'},{op:'isValid',a}
    ])
    assert(distance===5 && bytes.byteLength===21 && xy[0]===3 && xy[1]===4 &&
      text==='POINT (0 0)' && valid,'Mixed pool results')
    const transferred = await pool.run({op:'distance',a,b:bytes},{transfer:[bytes.buffer]})
    assert(transferred===5 && bytes.byteLength===0,'Pool transfer')
    const jobs = Array.from({length:77},(_,i)=>({op:'distance',a,b:'POINT ('+i+' 0)'}))
    const bad = jobs.slice()
    bad[1]={op:'invalid',a}
    await rejected(()=>pool.batch(bad),/Unknown/)
    await rejected(()=>pool.run({op:'area',a:()=>{}}))
    const inFlight = Promise.all([pool.batch(jobs),pool.batch(jobs),...jobs.map(job=>pool.run(job))])
    const release = pool.release(a)
    await rejected(()=>pool.run({op:'area',a}),/live geometry/)
    const [first,second,...singles] = await inFlight
    assert([first,second,singles].every(row=>row.length===jobs.length &&
      row.every((v,i)=>v===i)),'Queued results out of order')
    await release
    await rejected(()=>pool.release(a),/live geometry/)
    const pending = Array.from({length:9},()=>pool.run({op:'area',a:b}))
    pool.terminate()
    assert((await Promise.allSettled(pending)).every(r=>r.status==='rejected' &&
      /terminated/.test(r.reason.message)),'Pending jobs survived termination')
    await rejected(()=>pool.batch([]),/terminated/)
  } finally { pool.terminate() }
}
