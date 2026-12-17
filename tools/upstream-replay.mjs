import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync,spawnSync} from 'node:child_process'
import {copyFileSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
const read=file=>readFileSync(file,'utf8')
const json=file=>JSON.parse(read(file))
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const save=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+'\n')

export function replay(root,old,next){
  const cwd=mkdtempSync(root+'/client-')
  const source=dirname(old.stage)+'/consumer/'
  save(cwd+'/package.json',{private:true,type:'module'})
  const npm=(...args)=>execFileSync('npm',[...args,'--offline','--no-audit','--no-fund','--ignore-scripts',
    '--no-save','--package-lock=false','--cache',root+'/target/npm-cache'],{cwd,encoding:'utf8'})
  function install({report,archiveFile,stage}){
    assert.equal(hash(archiveFile),report.sha256)
    npm('install',archiveFile)
    const pkg=cwd+'/node_modules/'+report.name+'/'
    const dist=dirname(stage)+'/package/'
    for(const file of ['package.json','README.md',...json(dist+'package.json').files])
      assert.equal(hash(pkg+file),hash(dist+file),file)
  }
  const full=read(source+'smoke.mjs')
  const frozen=full.replace(/^if\(jts\.JTSVersion\.CURRENT_VERSION.*Wrong JTS release.*$/m,'')
  assert.notEqual(frozen,full)
  const scripts=['smoke','example','geojson']
  for(const file of ['example.mjs','geojson.mjs','geojson.ts','pool-types.ts','worker-types.ts','api.mts'])
    copyFileSync(source+file,cwd+'/'+file)
  function check(smoke){
    for(const ext of ['mjs','mts'])writeFileSync(cwd+'/smoke.'+ext,smoke)
    const js={}
    for(const key of scripts){
      const r=spawnSync(process.execPath,[key+'.mjs'],{cwd,encoding:'utf8',timeout:60000})
      assert(!r.error&&!r.signal,'Consumer process failed '+(r.error??r.signal))
      const message=r.stderr.split('\n').find(line=>/^\w*Error:/.test(line))
      js[key]=r.status===0?'passed':(message??'exit '+r.status).slice(0,280)
    }
    const types=spawnSync(resolve('node_modules/.bin/tsc'),['--pretty','false','--noEmit','--strict','--module','nodenext','--target','es2022',
      'smoke.mts','geojson.ts','worker-types.ts','pool-types.ts','api.mts'],{cwd,encoding:'utf8',timeout:120000})
    const diagnostics=types.stdout.split('\n').filter(line=>line.includes('error TS'))
    assert(!types.error&&!types.signal&&(types.status===0||diagnostics.length),types.stderr)
    return {js,typescript:{pathErrors:diagnostics.filter(s=>s.startsWith('api.mts(')).length,
      consumerErrors:diagnostics.filter(s=>!s.startsWith('api.mts('))}}
  }
  install(next)
  const candidate=check(frozen)
  // Even two staged stable packages can share an npm version. Uninstall
  // first and verify every restored asset, including the embedded engine.
  npm('uninstall',next.report.name)
  install(old)
  const rollback=check(full)
  assert(Object.values(rollback.js).every(v=>v==='passed'),JSON.stringify(rollback))
  assert(!rollback.typescript.pathErrors&&!rollback.typescript.consumerErrors.length,JSON.stringify(rollback))
  return {candidate,rollback:{sha256:old.report.sha256,verified:true}}
}

