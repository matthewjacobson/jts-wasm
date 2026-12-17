import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {candidate} from './stage-npm.mjs'

test('staging requires the verified upstream package and exact version tag', t=>{
  const dir=mkdtempSync(join(tmpdir(),'jts-stage-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file='jts-wasm-1.2.3.tgz'
  const pkg={name:'jts-wasm',version:'1.2.3',jtsVersion:'1.20.0',private:false,license:'Apache-2.0',
    repository:{url:'git+https://github.com/matthewjacobson/jts-wasm.git'}}
  mkdirSync(dir+'/package')
  const pack=(data)=>{
    writeFileSync(dir+'/package/package.json',JSON.stringify(data))
    execFileSync('tar',['-czf',file,'package/package.json'],{cwd:dir})
    return createHash('sha256').update(readFileSync(dir+'/'+file)).digest('hex')
  }
  const row={name:pkg.name,profile:'upstream',private:false,file,sha256:pack(pkg)}
  const manifest=(...packages)=>writeFileSync(dir+'/manifest.json',JSON.stringify({version:pkg.version,jts:pkg.jtsVersion,packages}))
  const check=()=>candidate(dir,'v1.2.3')
  manifest(row)
  assert.equal(check(),dir+'/'+file)
  assert.throws(()=>candidate(dir,'v1.2.4'))
  manifest(row,row)
  assert.throws(check)
  for(const change of [{private:true},{profile:'experimental'},{name:'other'},{file:'../'+file},{sha256:'bad'}]){
    manifest({...row,...change})
    assert.throws(check)
  }
  manifest({...row,sha256:pack({...pkg,name:'other'})})
  assert.throws(check)
})
