import {open, prepare} from './workloads.js'

let api, run
self.onmessage = async ({data: {engine, data, name, trace}}) => {
  try {
    if (engine) api = await open(engine)
    else if (data) run = prepare(api, data)
    self.postMessage({result: name ? run(name, undefined, trace) : null})
  } catch (e) { self.postMessage({error: String(e)}) }
}
