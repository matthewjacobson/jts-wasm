import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {delimiter} from 'node:path'
import {init} from '../../target/range-app/consumer/engine.js'
import {standard} from './adapters.js'
import {layer} from '../../target/range-app/consumer/kernel.js'
import {projection,mile,polys} from '../../target/range-app/consumer/spatial.js'
import {jar,version} from '../../tools/bindings.mjs'

const out='target/range-app'
const e=await init(),factory=new e.jts.geom.GeometryFactory()
const wkb=g=>Buffer.from(factory.fromGeoJSON(g).toWKB()).toString('base64')
const adapter=standard(e)
const source=layer(adapter)
const d=Math.PI/180
function arc([x,y],[u,v]){
  const a=Math.sin((v-y)*d/2)**2+Math.cos(y*d)*Math.cos(v*d)*Math.sin((u-x)*d/2)**2
  return 12742.0176*Math.asin(Math.sqrt(a))
}
// Freeze sites across engines even when interior point algorithms differ.
const {inverse}=projection(source.meta.origin)
const sites=source.meta.features.flatMap(f=>[2,80,450,900,1609].map(km=>[inverse(f.label),km]))
const box=(a,b,c,d)=>[[a,b],[c,b],[c,d],[a,d],[a,b]]
const testData=JSON.stringify({type:'FeatureCollection',features:[
  {type:'Feature',properties:{name:'A'},geometry:{type:'Polygon',coordinates:[box(-2,-2,2,2),box(-1,-1,1,1)]}},
  {type:'Feature',properties:{name:'B'},geometry:{type:'MultiPolygon',coordinates:[[box(0,0,2,2)],[box(3,3,4,4)]]}}
]})
const custom=layer(adapter,testData)
execFileSync('javac',['-d',out,'-cp',jar,'examples/range/RangeOracle.java'])

const inputs=new Map()
async function check(remote,build){
  const data=[],times=[]
  let maxProjectionDeltaKm=0
  async function verify(reference,tests,text){
    const meta=remote?(await remote.request({load:true,text})).meta:reference.meta
    assert.equal(meta.features.length,reference.meta.features.length)
    // Browser and Node trigonometry can round differently. Require exact
    // projected inputs across browser engines using the same Chromium runtime.
    for(const [i,f] of meta.features.entries()){
      assert.equal(f.name,reference.meta.features[i].name)
      const a=polys(f.geometry).flat(3),b=polys(reference.meta.features[i].geometry).flat(3)
      assert.equal(a.length,b.length)
      for(let j=0;j<a.length;j++)maxProjectionDeltaKm=Math.max(maxProjectionDeltaKm,Math.abs(a[j]-b[j]))
      assert(maxProjectionDeltaKm<1e-8,'Input mismatch '+f.name+' '+maxProjectionDeltaKm+' km')
    }
    const input=[meta.builtin?'states':'layer',...meta.features.map(f=>wkb(f.geometry))].join('\t')
    if(inputs.has(text))assert(inputs.get(text)===input,'Browser input mismatch')
    else inputs.set(text,input)
    data.push(input)
    const {inverse}=projection(meta.origin)
    for(const [site,km] of tests){
      const {area,ring,results,ms}=remote?(await remote.request({site,km})).result:reference.analyze(site,km)
      assert.equal(ring.length,257)
      for(const p of ring)assert(Math.abs(arc(site,inverse(p))-km)<1e-7)
      const row=[area,wkb({type:'Polygon',coordinates:[ring]})]
      assert.equal(new Set(results.map(r=>r.id)).size,results.length)
      for(const r of results){
        assert(r.share>0&&r.share<=1)
        row.push(r.id,wkb(r.geometry),r.area,r.share)
      }
      if(text&&km===50)assert.equal(results.length,1)
      if(text&&km===800)assert(area<results.reduce((sum,f)=>sum+f.area,0))
      data.push(row.join('\t'))
      times.push(ms)
    }
  }
  await verify(source,[[source.meta.start.site,350*mile],[[-124,30],1],...sites])
  await verify(custom,[[[0,0],50],[[1,1],100],[[1,1],800],[[2,3],.1]],testData)
  for(const coordinates of [[box(0,0,2,3).slice(1)],[[[0,0],[1,1],[1,0],[0,1],[0,0]]],[box(-179,-1,179,1)]]){
    const text=JSON.stringify({type:'Polygon',coordinates})
    if(remote)await assert.rejects(remote.request({load:true,text}),/Expected closed|Invalid or empty|regional data/)
    else assert.throws(()=>layer(adapter,text))
  }
  const oracle=JSON.parse(execFileSync('java',['-cp',out+delimiter+jar,'RangeOracle'],{
    input:data.join('\n')+'\n',encoding:'utf8'
  }))
  assert.equal(oracle.cases,times.length)
  times.sort((a,b)=>a-b)
  return {node:process.version,chromium:remote?.version,jts:version,build,maxProjectionDeltaKm,
    ...oracle,medianMs:times[Math.floor(times.length/2)],p95Ms:times[Math.floor(times.length*.95)]}
}
if(process.argv.includes('--compare')){
  const {openWorker}=await import('./oracle-browser.mjs')
  const reports={}
  for(const [name,build] of Object.entries(JSON.parse(readFileSync(out+'/sizes.json')))){
    console.log('Verifying',name)
    const remote=await openWorker(build.file)
    try{
      reports[name]=await check(remote,build)
      console.log(name,reports[name].cases,'passed')
    }finally{await remote.close()}
  }
  writeFileSync(out+'/correctness.json',JSON.stringify(reports,null,2)+'\n')
}else{
  const report=await check(null,JSON.parse(readFileSync(out+'/build.json')))
  console.log(report)
  writeFileSync(out+'/oracle.json',JSON.stringify(report,null,2)+'\n')
}
