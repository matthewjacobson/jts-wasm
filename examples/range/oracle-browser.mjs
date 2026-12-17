import {chromium} from 'playwright-core'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

// Exercise a fresh instance of the exact worker embedded in each HTML file.
// Use its public message protocol so all three runs include serialization.
export async function openWorker(file){
  const browser=await chromium.launch()
  try{
    const page=await browser.newPage()
    await page.goto(pathToFileURL(resolve('target/range-app',file)).href)
    await page.waitForSelector('#export:enabled')
    assert.equal(page.workers().length,1)
    await page.evaluate(url=>{
      const w=new Worker(url)
      let id=0
      window.request=args=>new Promise((resolve,reject)=>{
        const deadline=setTimeout(()=>reject(Error('Worker timed out')),15000)
        w.onmessage=({data})=>{
          clearTimeout(deadline)
          if(data.id!==id||data.error)reject(Error(data.error||'Out-of-order result'))
          else resolve(JSON.stringify(data))
        }
        w.onerror=e=>reject(Error(e.message))
        w.postMessage({id:++id,...args})
      })
    },page.workers()[0].url())
    return {
      version:browser.version(),
      async request(args){return JSON.parse(await page.evaluate(args=>window.request(args),args))},
      close:()=>browser.close()
    }
  }catch(error){
    await browser.close()
    throw error
  }
}
