import { measureGIS } from './gis-run.mjs'

const report={userAgent:navigator.userAgent}
try {
  // Check compiler availability independently of WasmGC and the JTS module.
  await WebAssembly.compile(Uint8Array.of(0,97,115,109,1,0,0,0))
  report.emptyModule=true
  const {init}=await import('/target/native/index.js')
  const start=performance.now()
  const engine=await init()
  report.initMs=performance.now()-start
  const data=await (await fetch('/data')).json()
  report.first=measureGIS(engine,data,5,true).europe
  await new Promise(resolve=>setTimeout(resolve,500))
  report.second=measureGIS(engine,data,5,true).europe
} catch(error) {
  report.error=String(error)
}
await fetch('/'+location.hash.slice(1),{method:'POST',body:JSON.stringify(report)})
