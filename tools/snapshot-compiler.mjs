import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {verify} from '../bench/upstream/compile.mjs'

const {version}=JSON.parse(readFileSync('tools/teavm-lock.json'))
export function checkSnapshot(work,pin){
  assert.match(pin.version,/^\d+\.\d+\.\d+-SNAPSHOT$/)
  assert.match(pin.commit,/^[0-9a-f]{40}$/)
  assert.notEqual(resolve(work),process.cwd())
  verify(work+'/target/jts-cache/jts-core-'+pin.version+'.jar',pin.jar)
  const pom=readFileSync(work+'/pom.xml','utf8')
  assert(pom.includes('<teavm.version>'+version+'</teavm.version>') && pom.includes('>FULL</optimizationLevel>'),
    'Review snapshot compiler and optimization level')
}

export async function pinnedCompiler(work,pin,offline){
  checkSnapshot(work,pin)
  if(version!=='0.17.1')return {mode:'stock',version}
  const {patchCompiler}=await import('./snapshot-twkb.mjs')
  return patchCompiler(work,offline)
}
