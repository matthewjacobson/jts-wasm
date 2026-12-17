import {engine} from './bootstrap.js'
import {layer} from './kernel.js'

let current
self.onmessage=async({data:{id,load,text,site,km}})=>{
  try{
    const e=await engine
    const next=load?layer(e,text):current
    const {meta}=next
    const result=load?next.analyze(meta.start.site,meta.start.km):next.analyze(site,km)
    current=next
    postMessage({id,meta:load?meta:undefined,result})
  }catch(err){
    postMessage({id,error:err instanceof SyntaxError?'Could not parse this GeoJSON file.':err.message||'This geometry could not be processed.'})
  }
}
