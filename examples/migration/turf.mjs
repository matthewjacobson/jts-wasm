import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {gzipSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'
import {delimiter} from 'node:path'
import assert from 'node:assert/strict'
import {jar} from '../../tools/bindings.mjs'
import {wkt} from './verify.mjs'
import {json} from '../../tools/reference/package.mjs'

export const wasmAlias = {'jts-wasm/jts.wasm?url':fileURLToPath(import.meta.resolve('jts-wasm/jts.wasm'))}
export async function buildTurf(root) {
  const sizes = {}
  for (const name of ['stock','replacement']) {
    const alias = name==='stock' ? {} : {...wasmAlias,'@turf/jsts':resolve(root,'turf-adapter.js')}
    const {metafile} = await build({
      entryPoints:[root+'/turf-entry.js'],alias,metafile:true,
      bundle:true,minify:true,format:'esm',target:'es2022',external:['node:*'],
      publicPath:'/migration/turf/',loader:{'.wasm':'file'},outfile:root+'/dist/turf/'+name+'.js'
    })
    const sources = Object.keys(metafile.inputs)
    assert.equal(sources.some(f=>f.includes('/@turf/jsts/')),name==='stock')
    assert.equal(sources.some(f=>f.includes('/node_modules/jts-wasm/')),name==='replacement')
    sizes[name] = Object.keys(metafile.outputs).reduce((sum,f)=>sum+gzipSync(readFileSync(f)).length,0)
  }
  return sizes
}

// Run Turf's own projection, iteration, metadata handling and inverse projection.
export async function compareTurf(page, sizes, full) {
  const rows = []
  for (const name of ['stock','replacement']) {
    rows.push(await page.evaluate(async ({name,full}) => {
      const {parcels} = await (await fetch('./cases.json')).json()
      const toGeo = coords => typeof coords[0]==='number' ? [4.9+coords[0]/77000,46.16+coords[1]/111000] : coords.map(toGeo)
      const features = parcels.filter((p,i)=>p.geometry.coordinates.length>1 || i%(full?11:91)===0)
        .map(({id,geometry:g})=>({type:'Feature',properties:{id},geometry:{type:g.type,coordinates:toGeo(g.coordinates)}}))
      const ring = features[0].geometry.coordinates[0]
      features.push({type:'Feature',properties:{id:'point'},geometry:{type:'Point',coordinates:ring[0]}},
        {type:'Feature',properties:{id:'line'},geometry:{type:'LineString',coordinates:ring.slice(0,3)}})
      const input = {type:'FeatureCollection',features}
      const start = performance.now()
      const {adapter,buffer} = await import('./turf/'+name+'.js')
      const loadMs = performance.now()-start
      const run = radius => buffer(input,radius,{units:'meters',steps:8}).features
      const warm = run(5)
      if (warm.length!==features.length || warm.some((f,i)=>f.properties.id!==features[i].properties.id))
        throw Error('Lost positive buffers or IDs')
      run(-2)
      const samples = []
      let output
      for (let i=0;i<(full?7:1);i++) {
        const start = performance.now()
        output = [run(5),run(-2)]
        samples.push(performance.now()-start)
      }
      if (output[1].length>=features.length) throw Error('No collapsed buffers')
      // Record projected inputs before Turf drops empty buffers and inverts the projection.
      const trace = []
      const {BufferOp,GeoJSONReader,GeoJSONWriter} = adapter
      const read = GeoJSONReader.prototype.read, write = GeoJSONWriter.prototype.write
      const op = BufferOp.bufferOp
      GeoJSONReader.prototype.read = function(g) {
        trace.push({input:g,id:features[trace.length%features.length].properties.id})
        return read.call(this,g)
      }
      BufferOp.bufferOp = function(g,distance,steps) {
        Object.assign(trace.at(-1),{distance,steps})
        return op.call(this,g,distance,steps)
      }
      GeoJSONWriter.prototype.write = function(g) {
        return trace.at(-1).result = write.call(this,g)
      }
      try { run(5); run(-2) } finally {
        GeoJSONReader.prototype.read = read
        GeoJSONWriter.prototype.write = write
        BufferOp.bufferOp = op
      }
      return {name,loadMs,samples,output,trace,inputs:features.length}
    },{name,full}))
  }
  const pairs = [], differences = []
  for (const i of [0,1]) {
    const a = rows[0].output[i], b = rows[1].output[i]
    const byId = features => new Map(features.map(f=>[f.properties.id,f]))
    const stock = byId(a), replacement = byId(b)
    assert.equal(stock.size,a.length)
    assert.equal(replacement.size,b.length)
    for (const id of new Set([...stock.keys(),...replacement.keys()])) {
      const first = stock.get(id), second = replacement.get(id)
      const key = (i===0 ? '+5m ' : '-2m ')+id
      if (!first || !second) {
        differences.push(key+' only in '+(first ? 'stock' : 'replacement'))
        continue
      }
      assert.deepEqual(first.properties,second.properties)
      pairs.push(['pair',key,wkt(first.geometry),wkt(second.geometry)])
    }
  }
  for (const r of rows) {
    assert.equal(r.trace.length,2*r.inputs)
    for (const [index,{id,input,result,distance,steps}] of r.trace.entries()) {
      assert(Math.abs(distance-(index<r.inputs ? 5 : -2))<1e-10 && steps===8)
      const shape = result.coordinates.flat(Infinity).length ? wkt(result) : 'POLYGON EMPTY'
      pairs.push([r.name,id,wkt(input),shape,distance,steps])
    }
    delete r.trace
  }
  const dir = 'target/migration'
  const diffs = execFileSync('java',['-cp',dir+delimiter+jar,'MigrationOracle','turf'],{
    input:pairs.map(pair=>pair.join('\t')).join('\n')+'\n', encoding:'utf8'
  }).trim()
  const counts = rows.map(r=>r.output.map(group=>group.length))
  for (const r of rows) delete r.output
  for (const r of rows) r.jvmDifferences = []
  if (diffs) for (const line of diffs.split('\n')) {
    const [name,reason] = line.split('\t')
    if (name==='pair') differences.push(reason)
    else rows.find(r=>r.name===name).jvmDifferences.push(reason)
  }
  const version = name => json('examples/migration/node_modules/@turf/'+name+'/package.json').version
  return {buffer:version('buffer'),jsts:version('jsts'),sizes,counts,rows,differences}
}
