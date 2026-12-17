import {init} from '../../target/native/index.js'
import {createGeoJSON} from '../../geojson.js'
import {createWorkerPool} from '../../worker-pool.js'
import {measureGIS} from './gis-run.mjs'
import {fixture,prepareExpression} from '../random/expression-cases.mjs'
import {prepare,restore} from '../random/restore-cases.mjs'
import {familyShapes,frames,sourceWkt} from '../random/routine-families.mjs'
import {wkt,modes} from '../random/topology-cases.mjs'

export async function run() {
  const result={agent:navigator.userAgent,isolated:crossOriginIsolated,checks:{}}
  const check=async (name,fn)=>{
    try {result.checks[name]=await fn()??true}
    catch(e) {result.checks[name]={error:String(e).slice(0,400),stack:e.stack?.slice(0,500)}}
  }
  const start=performance.now()
  const e=await init()
  result.initMs=performance.now()-start
  const square='POLYGON ((0 0,6 0,6 5,0 5,0 0))'
  await check('geojson',()=>{
    const codec=createGeoJSON(e)
    const f=codec.read({type:'Feature',id:0,properties:null,geometry:{type:'Point',coordinates:[1,2]}})
    if(f.geometry.getY()!==2||codec.write(f).id!==0)throw Error('Invalid feature')
  })
  await check('gis',async()=>measureGIS(e,await (await fetch('/gis.json')).json()))
  await check('rounding',async()=>{
    const cases=await (await fetch('/rounding.json')).json()
    cases.push({family:'stars',seed:357386,holes:[0,0,0,0,5]},
      {family:'translatedStars',seed:357439,holes:[0,0,4]},
      {family:'stars',seed:2308722,holes:[0,0,6]},
      {family:'stars',seed:2320014,holes:[0,0,0,0,0,0,4]},
      {family:'stars',seed:2323898,holes:[0,0,5]},
      {family:'translatedStars',seed:2333254,holes:[0,7]},
      {family:'translatedStars',seed:2311716,holes:[9]},
      {family:'stars',seed:4112580,holes:[0,0,6]},
      {family:'stars',seed:5103858,holes:[0,10]},
      {family:'translatedStars',seed:5106880,holes:[0,0,0,0,0,5]})
    const engine=await init(undefined,modes.all)
    for(const {family,seed,holes} of cases) {
      const g=restore(engine,prepare(engine,family,seed))
      const actual=Array.from({length:g.getNumGeometries()},(_,i)=>g.getGeometryN(i).getNumInteriorRing()).sort((a,b)=>a-b)
      if(seed===2320014 && g.getBoundary().distance(engine.read('POINT (630 649)'))<=3)
        throw Error('Spurious shared edge')
      if(!g.isValid()||String(actual)!==String(holes))throw Error('Rounding '+family+' '+seed)
    }
    const small=[[8700104,'translated',[1]],[8702972,'translated',[0,1]],
      [8709472,'fixed',[1]],[8702114,'translated',[0,0,0]],[8700138,'ordinary',[2]],
      [8718386,'translated',[0,1]],[8707028,'translated',[0,0,0]],[8710688,'translated',[0,0]],
      [8703522,'translated',[0,0]],[8703692,'translated',[0,0,0]],[8709304,'translated',[2]],
      [8713204,'translated',[1]],[8723530,'translated',[1]],[14707452,'translated',[0,0]],
      [14710260,'translated',[2]],[14714412,'fixed',[2]],[14727826,'fixed',[0,1]],
      [18714614,'translated',[0,0]],[18726232,'fixed',[0,0]],
      [20780048,'translated',[0,0]],[20811514,'translated',[1]],
      [22788490,'translated',[0,0,0]]]
    for(const [seed,frame,holes] of small){
      const {origin,scale}=frames[frame]
      const inputs=familyShapes('nearCopies',seed).map(p=>engine.read(wkt(
        p.map(r=>r.map(([x,y])=>[x+origin,y+origin])))))
      const g=restore(engine,{inputs,scale})
      const actual=Array.from({length:g.getNumGeometries()},(_,i)=>g.getGeometryN(i).getNumInteriorRing()).sort((a,b)=>a-b)
      if(!g.isValid()||String(actual)!==String(holes))throw Error('Small overlay '+seed)
      if(seed===18714614||seed===18726232){
        const xy=g.toFloat64Array()
        const has=(x,y)=>xy.some((v,j)=>j%2===0&&v-origin===x&&xy[j+1]-origin===y)
        if(seed===18714614 && (!has(96,100.75)||!has(96.25,101)))
          throw Error('Gap between components closed')
        if(seed===18726232 && (!has(98,271)||!has(97.9375,270)))
          throw Error('Narrow tip removed')
      }
    }
    const complex=[['stars',22118218,'translated',[0,7]],['diamonds',14626302,'ordinary',[0]],['islands',8801334,'fixed',[0,0,0,0,0]],
      ['islands',8810906,'ordinary',[0,0,0,0,1,1]],['islands',8813926,'translated',[0,0,1,2]]]
    for(const [family,seed,frame,holes] of complex){
      const {origin,scale}=frames[frame]
      const inputs=familyShapes(family,seed).map(p=>engine.read(sourceWkt(family,
        p.map(r=>r.map(([x,y])=>[x+origin,y+origin])))))
      const g=restore(engine,{inputs,scale})
      const actual=Array.from({length:g.getNumGeometries()},(_,i)=>g.getGeometryN(i).getNumInteriorRing()).sort((a,b)=>a-b)
      if(!g.isValid()||String(actual)!==String(holes))throw Error('Ring overlay '+seed)
      if(family==='diamonds'){
        const xy=g.toFloat64Array()
        let hits=0
        for(let i=0;i<xy.length-2;i+=2)
          if(Math.hypot(xy[i]-origin-14604/77,xy[i+1]-origin-18298/77)<1e-8)hits++
        if(hits!==1)throw Error('Split diamond crossing')
      }
    }
    const expressions=[
      ['restore','float',[0]],['majority','tenths',[3]],['cut','fine',[1]],
      ['parity','float',[0,0,0,0]],['five','float',[0,0]],['six','offset',[0,2]],
      ['majority','geographic',[4],34101216],
      ['parity','tenths',[0,0,0,0,0,0],38300248],['parity','offset',[0,0,0,0,0,0,0,0,0],38303276],
      ['parity','fine',[0,0,0,0,0,0],38300010],['parity','tenths',[0,0,0,0,0,0,0],40306566],
      ['parity','tenths',[0,0,0,0,0,0,0,0,0],40317896],
      ['parity','tenths',Array(8).fill(0),38300538],['parity','offset',Array(4).fill(0),38302116],
      ['parity','tenths',Array(7).fill(0),42309552],['parity','offset',Array(6).fill(0),44301874],
      ['parity','fine',Array(6).fill(0),48309228,0.0391355],
      ['parity','fine',Array(9).fill(0),48331226,0.026033],
      ['parity','tenths',Array(7).fill(0),48331980]
    ]
    for(const [seed,count] of [[46304038,6],[46306186,7],[46315770,7],[46326912,10]])
      for(const frame of ['tenths','offset'])expressions.push(['parity',frame,Array(count).fill(0),seed])
    const {text,scale}=fixture('parity','offset',46306186)
    const xor=engine.robustOverlay(engine.read(text[0]),engine.read(text[1]),'symDifference',scale)
    if(!xor.isValid()||xor.getNumGeometries()!==6)throw Error('Large-offset binary XOR')
    for(const [name,frame,holes,seed=35000000,area] of expressions){
      const g=prepareExpression(engine,name,frame,seed)()
      const actual=Array.from({length:g.getNumGeometries()},(_,i)=>g.getGeometryN(i).getNumInteriorRing()).sort((a,b)=>a-b)
      if(area!==undefined && Math.abs(g.getArea()-area)>1e-12)throw Error('Grid area '+seed)
      if(!g.isValid()||String(actual)!==String(holes))throw Error('Expression '+name+' '+frame)
    }
    const adaptive=[[46304038,7,20],[46306186,8,20],[46326912,11,80],[46315770,7,10],
      [58333668,7,40],[56335160,9,80],[40306516,9,40],[62318484,10,40],[62333040,7,80]]
    for(const [seed,count,expected] of adaptive)for(const frame of ['tenths','offset']){
      const {text,scale,apply}=fixture('parity',frame,seed)
      const expr=apply(engine.overlaySources(text.map(t=>engine.read(t)),scale))
      const {geometry:g,precisionScale,unresolved}=expr.toAdaptiveGeometry()
      if(unresolved||precisionScale!==expected||!g.isValid()||g.getNumGeometries()!==count)
        throw Error('Adaptive projection '+seed+'/'+frame)
    }
    const selections=[['restore',65600060,80,[0,0]],['pierce',65100050,80,[0,2]],
      ['windows',65200000,40,[12]],['nested',65300000,80,[0,0,0,0,0,4]],
      ['nested',65300014,160,[0,0,0,0,0,4],6],['weave',65400108,80,Array(19).fill(0)],
      ['weave',65400456,2560,Array(8).fill(0),10],['nested',68300478,10240,[0,0,0,0,0,0,0,0,2],10],
      ['islands',65500008,20,[...Array(17).fill(0),1]],['islands',65500342,80,Array(18).fill(0)]]
    for(const [name,seed,expected,holes,limit] of selections)for(const frame of ['tenths','offset']){
      const {text,scale,apply}=fixture(name,frame,seed)
      const expr=apply(engine.overlaySources(text.map(t=>engine.read(t)),scale))
      const {geometry:g,precisionScale,unresolved}=expr.toAdaptiveGeometry(limit)
      const actual=Array.from({length:g.getNumGeometries()},(_,i)=>g.getGeometryN(i).getNumInteriorRing()).sort((a,b)=>a-b)
      if(unresolved||precisionScale!==expected||!g.isValid()||String(actual)!==String(holes))
        throw Error('Adaptive rings '+seed+'/'+frame)
    }
    const quality=[['windows',65200000,2,10],['nested',68300292,7,9],['nested',68300478,7,10],
      ['nested',65300654,7,7],['weave',65400456,8,8],['weave',90401794,8,9]]
    for(const [name,seed,first,selected] of quality)for(const frame of ['tenths','offset']){
      const {text,scale,apply}=fixture(name,frame,seed)
      const expr=apply(engine.overlaySources(text.map(t=>engine.read(t)),scale))
      const r=expr.toAdaptiveGeometry(10,{preferredRefinements:3,relativeAreaTolerance:1e-7})
      const p=expr.toAdaptiveGeometry(10,{preferredRefinements:3})
      if(p.refinements!==first||r.unresolved||!r.geometry.isValid()||r.precisionScale!==scale*2**selected)
        throw Error('Area-aware refinement '+seed+'/'+frame)
    }
    const fine=fixture('nested','fine',65300014)
    const compact=fine.apply(engine.overlaySources(fine.text.map(t=>engine.read(t)),fine.scale))
    const projected=compact.toAdaptiveGeometry(10,{preferredRefinements:3,relativeAreaTolerance:1e-7})
    if(projected.refinements!==8||!projected.geometry.isValid())throw Error('Decimal refinement range')
    const outputCases=[['weave',65400238,10,9],['nested',74300676,10,1],['islands',74501114,10,1]]
    for(const [name,seed,local,world] of outputCases){
      const {text,scale,apply}=fixture(name,'offset',seed)
      const expr=apply(engine.overlaySources(text.map(t=>engine.read(t)),scale))
      const options={preferredRefinements:3,relativeAreaTolerance:1e-7}
      const r=expr.toAdaptiveGeometry(10,{...options,areaScoring:'output'})
      const p=expr.toAdaptiveGeometry(10,options)
      if(p.refinements!==local||r.refinements!==world||r.unresolved||!r.geometry.isValid())
        throw Error('Output area scoring '+seed)
    }
    const limits=await (await fetch('/limits.json')).json()
    for(const {name,frame,seed} of limits){
      const {text,scale,apply}=fixture(name,frame,seed)
      const expr=apply(engine.overlaySources(text.map(t=>engine.read(t)),scale))
      const r=expr.toAdaptiveGeometry(10,{preferredRefinements:3,relativeAreaTolerance:1e-7,areaScoring:'output'})
      if(!expr.toAdaptiveGeometry(6).unresolved||r.unresolved||!r.geometry.isValid()||
         ![7,8].includes(r.refinements)||r.precisionScale!==scale*2**r.refinements||
         !r.geometry.toFloat64Array().every(x=>Math.round(x*r.precisionScale)/r.precisionScale===x))
        throw Error('Large decimal grid '+seed)
    }
    for(const frame of ['extreme','minusTrillion']){
      const f=fixture('nested',frame,120001578)
      const expr=f.apply(engine.overlaySources(f.text.map(t=>engine.read(t)),f.scale))
      const r=expr.toAdaptiveGeometry(10)
      if(expr.toAdaptiveGeometry(8).refinements!==8||r.unresolved||r.refinements!==9||!r.geometry.isValid())
        throw Error('Ninth decimal refinement '+frame)
    }
    const placement=await (await fetch('/placement.json')).json()
    for(const {name,frame,seed} of placement){
      const f=fixture(name,frame,seed)
      const expr=f.apply(engine.overlaySources(f.text.map(t=>engine.read(t)),f.scale))
      const r=expr.toAdaptiveGeometry(10,{preferredRefinements:3,relativeAreaTolerance:1e-7,areaScoring:'output'})
      if(r.unresolved!==(name==='weave')||r.refinements!==(name==='weave'?0:8)||!r.geometry.isValid())
        throw Error('Shared-node projection '+frame+' '+seed)
    }
    return 2+placement.length+limits.length+cases.length+small.length+complex.length+expressions.length+2+2*(adaptive.length+selections.length+quality.length)+outputCases.length
  })
  for(const name of ['core','analysis','standard'])await check(name,async()=>{
    const profile=await import('/target/'+name+'/index.js')
    const api=await profile.init()
    if(name==='standard'&&('overlaySources' in api||api.read('POINT (2.88230376151711786 0)').getX()!==Number('2.88230376151711786')))
      throw Error('Standard API or WKT conversion mismatch')
    if(api.read(square).getArea()!==30)throw Error('Incorrect profile area')
  })
  await check('workers',async()=>{
    const pool=await createWorkerPool({size:2,chunkSize:1,shareModule:true,sharedBuffers:true})
    try {
      const ref=await pool.store(e.read(square).toWKB(),{placement:'encoded'})
      const values=await pool.batch(Array.from({length:8},()=>({op:'area',a:ref})))
      if(values.length!==8||values.some(v=>v!==30))throw Error('Invalid worker results')
      await pool.release(ref)
      return {sharedBuffers:pool.sharedBuffers}
    } finally {pool.terminate()}
  })
  return result
}
