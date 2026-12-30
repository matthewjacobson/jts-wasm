import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import test from 'node:test'
import {checkSnapshot} from './snapshot-compiler.mjs'

test('the private compiler requires a verified snapshot and the reviewed TeaVM pin',t=>{
  const work=mkdtempSync(tmpdir()+'/snapshot-compiler-')
  t.after(()=>rmSync(work,{recursive:true,force:true}))
  const pin={version:'1.21.0-SNAPSHOT',commit:'a'.repeat(40),jar:createHash('sha256').update('jar').digest('hex')}
  const pom='<teavm.version>0.17.1</teavm.version><optimizationLevel>FULL</optimizationLevel>'
  mkdirSync(work+'/target/jts-cache',{recursive:true})
  writeFileSync(work+'/target/jts-cache/jts-core-'+pin.version+'.jar','jar')
  writeFileSync(work+'/pom.xml',pom)
  checkSnapshot(work,pin)
  assert.throws(()=>checkSnapshot(process.cwd(),pin))
  assert.throws(()=>checkSnapshot(work,{...pin,version:'1.20.0'}),/SNAPSHOT/)
  assert.throws(()=>checkSnapshot(work,{...pin,commit:'master'}))
  assert.throws(()=>checkSnapshot(work,{...pin,jar:'0'.repeat(64)}),/SHA-256/)
  for(const change of [pom.replace('0.17.1','0.18.0'),pom.replace('FULL','SIMPLE')]){
    writeFileSync(work+'/pom.xml',change)
    assert.throws(()=>checkSnapshot(work,pin),/Review snapshot compiler/)
  }
})

test('incompatible compiler flags are rejected before building anything',()=>{
  for(const [script,args,message] of [
    ['tools/snapshot.mjs',['--teavm-dev'],/without the workaround/],
    ['tools/rehearse-jts.mjs',[],/requires --snapshot/],
    ['tools/build-jts.mjs',[],/Unknown option/]
  ]){
    const result=spawnSync(process.execPath,[script,'--offline','--twkb-workaround',...args],{encoding:'utf8'})
    assert.notEqual(result.status,0)
    assert.match(result.stderr,message)
  }
})
