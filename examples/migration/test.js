import {open, prepare} from './workloads.js'

const data = await (await fetch('./cases.json')).json()
let run
window.start = async (engine, mode) => {
  const start = performance.now()
  let loaded
  if (mode === 'worker') {
    const worker = new Worker(new URL('./worker.js',import.meta.url), {type:'module'})
    const send = message => new Promise((resolve, reject) => {
      worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data.result)
      worker.onerror = event => reject(Error(event.message))
      worker.postMessage(message)
    })
    await send({engine})
    loaded = performance.now()
    await send({data})
    run = (name,_,trace) => send({name,trace})
  } else {
    const api = mode === 'esbuild' ? await (await import(/* @vite-ignore */ new URL('./esbuild/'+engine+'.js',document.baseURI).href)).load()
      : await open(engine)
    loaded = performance.now()
    run = prepare(api, data)
  }
  return {loadMs: loaded-start, indexMs: performance.now()-loaded}
}

window.execute = async (name, capture) => {
  // Sample the page event loop throughout the job, including worker replies.
  await new Promise(resolve => setTimeout(resolve, 10))
  const start = performance.now()
  let tick = start, gap = 0
  function sample() {
    const now = performance.now()
    gap = Math.max(gap, now-tick)
    tick = now
  }
  const timer = setInterval(sample, 5)
  try {
    const result = await run(name, undefined, capture)
    const ms = performance.now()-start
    sample()
    return {ms, gap, errors: result.filter(x => x.error).length, result: capture ? result : null}
  } finally { clearInterval(timer) }
}
