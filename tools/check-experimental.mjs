// Test the separate installed package including its worker-only options.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {base} from './distribution.mjs'
const name=base.name+'-experimental'
const cwd=mkdtempSync(resolve('target/experimental/check-'))
writeFileSync(cwd+'/package.json','{"private":true,"type":"module"}')
execFileSync('npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund','--no-save',
  '--cache',resolve('target/npm-cache'),resolve('target/experimental',name+'-'+base.version+'.tgz')],{cwd})
const source=`import {init} from '${name}'
import {createWorker} from '${name}/worker'
import {createWorkerPool} from '${name}/worker-pool'
const api=await init(undefined,{robustGrid:true})
const a=api.read('POLYGON ((0 0,4 0,4 4,0 4,0 0))')
if(!api.overlaySources||api.robustOverlay(a,a,'intersection').getArea()!==16)throw Error('Enhanced overlay missing')
async function workerTypes(){
  const worker=await createWorker({robustArea:true})
  const pool=await createWorkerPool({robustIntersection:true})
  await pool.run({op:'union',a:a.write(),b:a.write(),robustOverlay:true})
  worker.terminate()
  pool.terminate()
}`
for(const ext of ['mts','mjs'])writeFileSync(cwd+'/test.'+ext,source)
execFileSync('node_modules/.bin/tsc',['--noEmit','--strict','--module','nodenext','--target','es2022',cwd+'/test.mts'],{stdio:'inherit'})
execFileSync(process.execPath,[cwd+'/test.mjs'],{stdio:'inherit'})
for(const args of [[],['--pool']])execFileSync(process.execPath,['bench/worker-browser.mjs','--check','--experimental',...args],
  {stdio:'inherit',env:{...process.env,JTS_WORKER_PACKAGE:cwd+'/node_modules/'+name}})
