import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cpus,arch,platform,release} from 'node:os'
import {createHash} from 'node:crypto'
import {chromium,firefox,webkit} from 'playwright-core'
import {rendererPid,rendererRSS} from '../../bench/browser-server.mjs'
import {sweep} from './sweep.js'

const out='target/range-app'
const sizes=JSON.parse(readFileSync(out+'/sizes.json'))
const names=Object.keys(sizes)
const url=file=>pathToFileURL(resolve(out,file)).href
const environment={node:process.version,cpu:cpus()[0].model,arch:arch(),platform:platform(),release:release()}
const runs=[],rounds=3
const memory=process.argv.includes('--memory')
const output=out+(memory?'/memory.json':'/timings.json')
for(const {file,sha256} of Object.values(sizes))
  assert.equal(createHash('sha256').update(readFileSync(out+'/'+file)).digest('hex'),sha256)
if(memory)writeFileSync(out+'/empty.html','<!doctype html><title>Blank</title>')
function stats(values){
  const s=values.toSorted((a,b)=>a-b),m=s.length>>1
  return {median:(s[m]+s[(s.length-1)>>1])/2,p95:s[Math.ceil(s.length*.95)-1]}
}
async function run(type,name,round){
  const browser=await type.launch(memory?{args:['--js-flags=--expose-gc']}: {})
  try{
    const page=await browser.newPage({viewport:{width:1400,height:880}})
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message.slice(0,160)))
    await page.context().route(/^https?:/,route=>{errors.push('External request');return route.abort()})
    const row={browser:type.name(),version:browser.version(),name,round}
    let pid,cdp
    async function rss(gc=false){
      if(gc){
        for(const w of page.workers())await w.evaluate(()=>globalThis.gc())
        await cdp.send('HeapProfiler.collectGarbage')
      }
      assert.equal(await rendererPid(browser),pid)
      return rendererRSS(pid)
    }
    if(memory){
      await page.goto(url('empty.html'))
      cdp=await page.context().newCDPSession(page)
      pid=await rendererPid(browser)
      row.empty=await rss(true)
    }
    // Capture the app's actual ready transition, independent of Playwright polling.
    await page.addInitScript(()=>{
      const observer=new MutationObserver(()=>{
        const button=document.getElementById('export')
        if(button&&!button.disabled){
          window.firstResult=performance.now()
          observer.disconnect()
        }
      })
      observer.observe(document,{attributes:true,attributeFilter:['disabled'],subtree:true})
    })
    await page.goto(url(sizes[name].file))
    await page.waitForFunction(()=>window.firstResult>0||!document.getElementById('toast').hidden)
    assert.equal(await page.textContent('#area'),'377,913')
    assert.equal(await page.textContent('#count'),'16')
    assert.equal(page.workers().length,1)
    if(memory){
      row.first=await rss()
      row.snapshots=[]
      for(let i=0;i<10;i++){
        const samples=await page.evaluate(sweep,10)
        assert.equal(samples[3].area,'377,913')
        row.snapshots.push(await rss())
      }
      row.afterGC=await rss(true)
    }else{
      row.startup=await page.evaluate(()=>window.firstResult)
      row.samples=await page.evaluate(sweep,40)
      row.samples.forEach(({area,count},i)=>{
        const reference=(runs[0]||row).samples[i%10]
        assert.deepEqual([area,count],[reference.area,reference.count])
      })
    }
    assert.deepEqual(errors,[])
    return row
  }finally{await browser.close()}
}
const summary={}
for(const type of memory?[chromium]:[chromium,firefox,webkit]){
  summary[type.name()]={}
  for(let round=0;round<rounds;round++)for(let i=0;i<names.length;i++){
    const name=names[(i+round)%names.length]
    const r=await run(type,name,round+1)
    runs.push(r)
    const group=runs.filter(x=>x.name===name&&x.browser===type.name())
    const median=fn=>stats(group.map(fn)).median
    const delta=fn=>median(x=>(fn(x)-x.empty)/1048576)
    const samples=group.flatMap(x=>x.samples)
    const result=memory?{
      firstMiB:delta(x=>x.first),highestSampleMiB:delta(x=>Math.max(x.first,...x.snapshots)),
      after100MiB:delta(x=>x.snapshots.at(-1)),afterGCMiB:delta(x=>x.afterGC)
    }:{
      startupMs:median(x=>x.startup),updates:samples.length,updateMs:stats(samples.map(s=>s.ms)),
      workerMs:stats(samples.map(s=>s.workerMs))
    }
    summary[type.name()][name]=result
    console.log(type.name(),name,round+1,JSON.stringify(result))
    writeFileSync(output,JSON.stringify({environment,sizes,rounds,summary,runs},null,2)+'\n')
  }
}
