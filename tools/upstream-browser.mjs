import {runtimeVersion} from './upstream-release.mjs'
import {checkWorkers} from '../bench/upstream/helper-workers.mjs'
import {smokeFor} from './upstream-fixtures.mjs'
// Reinstall the promoted tarballs instead of using a build directory.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium,firefox,webkit} from 'playwright-core'
const base=resolve('target/jts-build')
const {releases}=JSON.parse(readFileSync(base+'/matrix.json'))
const checks=[]
for(const {version,file,sha256} of releases){
  const tar=resolve(base,version,file)
  assert.equal(createHash('sha256').update(readFileSync(tar)).digest('hex'),sha256)
  const cwd=mkdtempSync(base+'/browser-')
  writeFileSync(cwd+'/package.json',JSON.stringify({private:true,type:'module'}))
  execFileSync('npm',['install','--offline','--ignore-scripts','--no-fund','--no-audit','--no-save',
    '--cache',resolve('target/npm-cache'),tar],{cwd})
  const code=smokeFor(version,JSON.parse(readFileSync(cwd+'/node_modules/jts-wasm/target/engine/api.json')))
    .replace('await init()', "await init(await WebAssembly.compile(bytesWasm,{builtins:['js-string']}))")
  const source="import bytesWasm from 'jts-wasm/jts.wasm'\n"+code+
    "\nwindow.release=jts.JTSVersion.CURRENT_VERSION.toString()"
  const bundle=await build({absWorkingDir:cwd,stdin:{contents:source,resolveDir:cwd},
    format:'esm',bundle:true,platform:'browser',external:['node:*'],loader:{'.wasm':'binary'},write:false})
  const workers=await checkWorkers(cwd)
  for(const engine of [chromium,firefox,webkit]){
    const browser=await engine.launch()
    try{
      const page=await browser.newPage()
      const errors=[]
      page.on('pageerror',e=>errors.push(e.message.slice(0,200)))
      await page.addScriptTag({type:'module',content:bundle.outputFiles[0].text})
      await page.waitForFunction(()=>window.release!==undefined,undefined,{timeout:10000})
        .catch(e=>{throw Error(errors.join('\n')||e.message)})
      assert.deepEqual(errors,[])
      assert.equal(await page.evaluate(()=>window.release),runtimeVersion(version))
      assert(workers.some(row=>row.browser===engine.name()))
      checks.push({version,file,sha256,browser:engine.name(),engine:browser.version(),worker:true,pool:true})
      console.log(version,engine.name(),'passed')
    }finally{await browser.close()}
  }
}
writeFileSync(base+'/browsers.json',JSON.stringify(checks,null,2)+'\n')
