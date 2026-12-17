// Exercise the installed primary distribution against each matching JVM.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {verify} from './compile.mjs'
import {runtimeVersion,release,releases as pins} from '../../tools/upstream-release.mjs'
import {bulkFixtures} from '../oracle.mjs'
import {checkBulk} from '../bulk-checks.js'

const base=resolve('target/jts-build')
const current=process.argv.includes('--current')
const releases=current ? [JSON.parse(readFileSync(base+'/'+pins.at(-1).version+'/report.json'))] :
  JSON.parse(readFileSync(base+'/matrix.json')).releases
const candidates=process.argv.includes('--candidates')
function inspectArrays(jts,jar,cwd){
  const api=JSON.parse(readFileSync(cwd+'/node_modules/jts-wasm/target/engine/api.json'))
  const arrays=api.filter(m=>m.path&&['instance','static','new'].includes(m.kind)&&m.id.includes('[]'))
  const jvm=JSON.parse(execFileSync('java',['-cp',jar,'bench/upstream/MatrixAudit.java']))
  const a=[Float64Array.of(2,1),Float64Array.of(1,1)],b=Float64Array.of(5,3)
  const wasm=[[...jts.math.Matrix.solve(a,b)],a.map(row=>[...row]),[...b]]
  assert.deepEqual(wasm[0],jvm[0])
  // Report any difference without requiring the current copy behavior forever.
  return {arrayParameters:arrays.length,voidReturns:arrays.filter(m=>m.result==='void').length,
    byteReads:arrays.filter(m=>m.result==='int'&&m.id.endsWith('.read(byte[])')).length,
    matrixSolve:{jvm,wasm}}
}
const results=[]
for(const {version,sha256,file} of releases){
  const jar=resolve('target/jts-cache/jts-core-'+version+'.jar')
  const archive=resolve(base,version,file)
  verify(jar,release(version).jar)
  verify(archive,sha256)
  const cwd=mkdtempSync(base+'/helper-')
  writeFileSync(cwd+'/package.json',JSON.stringify({private:true,type:'module'}))
  execFileSync('npm',['install','--offline','--ignore-scripts','--no-fund','--no-audit','--no-save',
    '--cache',resolve('target/npm-cache'),archive],{cwd})
  writeFileSync(cwd+'/engine.mjs',"export {init} from 'jts-wasm'\n")
  const {init}=await import(pathToFileURL(cwd+'/engine.mjs'))
  const engine=await init()
  assert.equal(engine.jts.JTSVersion.CURRENT_VERSION.toString(),runtimeVersion(version))
  const row={version,sha256,bulk:checkBulk(engine,bulkFixtures(jar))}
  console.log(version,'JVM bulk checks passed',row.bulk.fixtures,'fixtures')
  if(candidates){
    row.arrays=inspectArrays(engine.jts,jar,cwd)
    const {checkWorkers}=await import('./helper-workers.mjs')
    row.workers=await checkWorkers(cwd)
  }
  results.push(row)
}
writeFileSync(base+(candidates?'/adapters.json':current?'/bulk-current.json':'/bulk.json'),JSON.stringify(results,null,2)+'\n')
