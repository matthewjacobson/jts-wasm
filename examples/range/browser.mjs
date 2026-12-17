import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium,firefox,webkit} from 'playwright-core'
import {sweep} from './sweep.js'
import {polys} from './spatial.js'

const out='target/range-app'
const engine=process.argv[2]||'standard'
const file=engine==='standard'?'Range.html':JSON.parse(readFileSync(out+'/sizes.json'))[engine].file
const suffix=engine==='standard'?'':'-'+engine
const url=pathToFileURL(resolve(out,file)).href
const report=[]
for(const type of [chromium,firefox,webkit]){
  const browser=await type.launch()
  try{
    // WebKit's offline emulation blocks file: navigation itself.
    const p=await browser.newPage({viewport:{width:1400,height:880},acceptDownloads:true,offline:type!==webkit})
    await p.context().route(/^https?:/,route=>route.abort())
    p.setDefaultTimeout(12000)
    const errors=[],requests=[]
    p.on('pageerror',e=>errors.push(e.message.slice(0,200)))
    p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())})
    const text=id=>p.textContent('#'+id)
    const ready=()=>p.waitForSelector('#dot:not(.busy)',{state:'attached'})
    async function download(id){
      await p.click('#export')
      const [file]=await Promise.all([p.waitForEvent('download'),p.click('#'+id)])
      return readFileSync(await file.path(),'utf8')
    }
    const upload=body=>p.setInputFiles('#file',{name:'areas.geojson',mimeType:'application/geo+json',buffer:Buffer.from(body)})
    const start=performance.now()
    await p.goto(url)
    await p.waitForSelector('#export:enabled')
    const startupMs=Math.round(performance.now()-start)
    const initial=await text('status')
    assert.equal(await text('count'),'16')
    assert.equal(await text('area'),'377,913')
    if(type===chromium){
      await p.screenshot({path:out+'/desktop'+suffix+'.png'})
      await p.setViewportSize({width:390,height:844})
      await p.waitForFunction(()=>document.querySelector('canvas').width<=390*devicePixelRatio)
      await p.screenshot({path:out+'/mobile'+suffix+'.png'})
      await p.setViewportSize({width:1400,height:880})
    }
    await p.selectOption('#unit','km')
    assert.equal(await text('area'),'978,790')
    assert.equal(await p.inputValue('#distance'),'563.27')
    await p.selectOption('#unit','mi')
    await p.click('#sort')
    await p.click('[data-sort=name]')
    const names=await p.locator('.entry .name').allTextContents()
    assert.deepEqual(names,[...names].sort())
    await p.click('#place')
    await p.fill('#search','Denver')
    await p.press('#search','Enter')
    await ready()
    assert.equal(await text('placeName'),'Denver, CO')
    await p.fill('#distance','10')
    await p.press('#distance','Enter')
    await ready()
    assert.equal(await text('count'),'1')
    assert.equal(await text('area'),'314')
    await p.click('#focus')
    await p.click('#fit')
    await p.click('#canvas',{position:{x:430,y:350}})
    await ready()
    assert.notEqual(await text('placeName'),'Denver, CO')
    await p.click('#reset')
    await p.evaluate(()=>{
      const input=document.querySelector('#slider')
      for(const r of [20,300,500,1,1000,350]){
        input.value=r
        input.dispatchEvent(new Event('input'))
      }
    })
    await ready()
    assert.equal(await text('area'),'377,913')
    const {features}=JSON.parse(await download('geo'))
    assert.equal(features.length,16)
    for(const {geometry,properties} of features){
      assert.equal(properties.radius_mi,350)
      assert(properties.coverage_pct>0&&properties.coverage_pct<=100)
      for(const poly of polys(geometry))for(const [index,ring] of poly.entries()){
        assert.deepEqual(ring[0],ring.at(-1))
        let signed=0
        for(const [i,[x,y]] of ring.entries()){
          assert(x>=-180&&x<=180&&y>=-90&&y<=90)
          if(i)signed+=ring[i-1][0]*y-ring[i-1][1]*x
        }
        assert.equal(signed>0,index===0)
      }
    }
    const lines=(await download('csv')).split(/\r?\n/)
    assert.equal(lines.length,17)
    assert.match(lines[0],/covered_mi2/)
    assert.match(lines[1],/^"Missouri",/)
    // Wait for each result before the next input. Include messaging and UI
    // updates, exclude the next paint and Playwright round trips.
    const updates=await p.evaluate(sweep,40)
    const times=updates.map(r=>r.ms).sort((a,b)=>a-b)
    const values=updates.map(({count,area})=>[count,area])
    for(let i=10;i<40;i++)assert.deepEqual(values[i],values[i%10])
    if(report.length)assert.deepEqual(values.slice(0,10),report[0].sweep)
    await upload(JSON.stringify({type:'FeatureCollection',features}))
    await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('16 regions'))
    const geometry={type:'Polygon',coordinates:[[[-.01,-.01],[.01,-.01],[.01,.01],[-.01,.01],[-.01,-.01]]]}
    await upload(JSON.stringify({type:'FeatureCollection',features:['<b>A</b>','=B'].map(name=>({
      type:'Feature',properties:{name},geometry
    }))}))
    await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('2 regions'))
    assert.equal(await text('layerName'),'areas.geojson')
    assert.equal(await text('count'),'2')
    assert.equal(await text('area'),await p.locator('.entry > span:last-child').first().textContent())
    assert((await text('rows')).includes('<b>A</b>'))
    assert((await download('csv')).includes('"\'=B"'))
    await upload('{')
    await p.waitForSelector('#toast:not([hidden])')
    assert.match(await text('toast'),/parse/)
    assert.equal(await text('count'),'2')
    await p.click('#layer')
    await p.click('#restore')
    await ready()
    assert.equal(await text('count'),'16')
    await p.setViewportSize({width:390,height:844})
    await p.waitForFunction(()=>document.querySelector('canvas').width<=390*devicePixelRatio)
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.deepEqual(errors,[])
    assert.deepEqual(requests,[])
    report.push({browser:type.name(),version:browser.version(),startupMs,initial,externalRequests:requests.length,
      updates:times.length,medianMs:(times[19]+times[20])/2,p95Ms:times[37],sweep:values.slice(0,10)})
    console.log(report.at(-1))
  }finally{await browser.close()}
}
writeFileSync(out+'/browser'+suffix+'.json',JSON.stringify(report,null,2)+'\n')
