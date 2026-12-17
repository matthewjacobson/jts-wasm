import {prepare,restore} from '../random/restore-cases.mjs'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'

const results={}
for(const name of ['native','analysis','core']){
  const root='target/'+name
  const read=p=>readFileSync(root+'/'+p)
  const inventory=JSON.parse(read('inventory.json')).filter(m=>m.path)
  const files=['index.js','target/wasm/jts.wasm','target/wasm/runtime.mjs'].map(read)
  const {init}=await import('../../'+root+'/index.js')
  const engine=await init(undefined,{robustOrientation:true,robustGrid:true,robustArea:true,robustIntersection:true})
  const a=engine.read('POLYGON ((0 0,6 0,6 5,0 5,0 0))'),b=engine.read('POLYGON ((3 0,8 0,8 4,3 4,3 0))')
  assert.equal(engine.robustOverlay(a,b,'intersection').getArea(),12)
  const [x,y,z]=engine.overlaySources([a,b,b])
  assert.equal(x.difference(y.difference(z)).toGeometry().getArea(),30)
  for(const [family,seed,holes] of [['stars',357386,[0,0,0,0,5]],['translatedStars',357439,[0,0,4]],
    ['stars',2308722,[0,0,6]],['stars',2320014,[0,0,0,0,0,0,4]],['stars',2323898,[0,0,5]],
    ['translatedStars',2333254,[0,7]],['translatedStars',2311716,[9]],['stars',4112580,[0,0,6]],
    ['stars',5103858,[0,10]],['translatedStars',5106880,[0,0,0,0,0,5]]]){
    const restored=restore(engine,prepare(engine,family,seed))
    assert(restored.isValid())
    assert.deepEqual(Array.from({length:restored.getNumGeometries()},
      (_,i)=>restored.getGeometryN(i).getNumInteriorRing()).sort((a,b)=>a-b),holes)
  }
  assert(a.prepare().intersects(b))
  assert.deepEqual([...engine.createSTRtree([a,b]).query(a)].sort(),[0,1])
  assert.deepEqual(engine.readWKB(a.toWKB()).toGeoJSON(),a.toGeoJSON())
  assert(engine.readWKB(engine.read('POINT (3 4)').toWKB()).getX()===3)
  assert.equal(!!engine.jts.simplify,name!=='core')
  if(name!=='core') assert.equal(new engine.jts.linearref.LengthIndexedLine(engine.read('LINESTRING (0 0,3 4)')).getEndIndex(),5)
  execFileSync('node_modules/.bin/tsc',['--strict','--noEmit','--target','es2022','--module','nodenext',root+'/index.d.ts'],{stdio:'inherit'})
  // Exercise package sideEffects and verify an unused engine actually disappears.
  const source="import {init} from './"+root+"/index.js'; import {createGeoJSON} from './geojson.js';"
  async function bundle(body) {
    const out=await build({stdin:{contents:source+body,resolveDir:process.cwd()},bundle:true,minify:true,
      platform:'browser',format:'esm',external:['node:*'],write:false,metafile:true})
    return {js:out.outputFiles[0].contents.length,inputs:Object.keys(Object.values(out.metafile.outputs)[0].inputs)}
  }
  const used=await bundle('export {init}'),unused=await bundle('export {createGeoJSON}')
  assert(used.inputs.includes(root+'/index.js')&&!used.inputs.includes('geojson.js'))
  assert(!unused.inputs.some(f=>f.startsWith(root+'/')))
  results[name]={signatures:inventory.length,owners:new Set(inventory.map(m=>m.owner)).size,wasm:files[1].length,
    raw:files.reduce((n,b)=>n+b.length,0),gzip:files.reduce((n,b)=>n+gzipSync(b,{level:9}).length,0),
    bundledJS:used.js,adapterAlone:unused.js}
}
console.table(results)
assert(results.native.gzip>results.analysis.gzip && results.analysis.gzip>results.core.gzip)
writeFileSync('target/profile-sizes.json',JSON.stringify(results,null,2)+'\n')
