import {init} from 'jts-wasm'
import asset from 'jts-wasm/jts.wasm'
import {calculate} from './model.js'

const ready = init(new URL(asset,import.meta.url))
self.onmessage = async ({data:{id,state}}) => {
  try {
    self.postMessage({id,result:calculate(await ready,state)})
  } catch (err) {
    self.postMessage({id,error:err.message || String(err)})
  }
}
