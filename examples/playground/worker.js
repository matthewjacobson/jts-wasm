import {init} from 'jts-wasm'
import asset from 'jts-wasm/jts.wasm'
import {calculate} from './model.js'

// Each algorithm has a separate worker, so either can finish if the other times out.
const mode = self.name
const ready = init(new URL(asset,import.meta.url),{overlay:mode})
self.onmessage = async ({data:{id,state}}) => {
  try {
    self.postMessage({id,result:calculate(await ready,state,mode)})
  } catch (err) {
    self.postMessage({id,result:{error:err.message || String(err)}})
  }
}
