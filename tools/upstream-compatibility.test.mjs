import test from 'node:test'
import assert from 'node:assert/strict'
import {compatibility} from './upstream-compatibility.mjs'
import {withVersion,stageRelease} from './stage-jts.mjs'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'

test('old calls catch changed results, excess callback keys and reused JS names',()=>{
  const api=['read','visit','run','gone','wide'].map(name=>({id:name,path:'A.'+name,owner:'A'}))
  const types=members=>'export interface Engine { jts: { A: { '+members+' } } }'
  const old={api,types:types('read(): string; visit(impl: { run(): void, done(): boolean }): void; run(a: number): void; gone(): void; wide(a: number): void')}
  const next={api:[...api.filter(m=>!['run','gone'].includes(m.id)),{id:'run2',path:'A.run'}],
    types:types('read(): number; visit(impl: { run(): void }): void; run(a: string): void; wide(a: number | string): void')}
  const result=compatibility(old,next,{from:'v1',to:'v2',removed:['run','gone']})
  assert.deepEqual(result.lostPaths,['A.gone'])
  assert.equal(result.removals[0].impact,'signature removed, name retained')
  assert.equal(result.checkedCalls,5)
  assert.deepEqual(result.incompatibleCalls.map(p=>p.path),['A.read','A.visit','A.run','A.gone'])
})

test('staging preserves old tag metadata and refuses a stale pin or downgrade',()=>{
  const dir=mkdtempSync(tmpdir()+'/jts-stage-')
  mkdirSync(dir+'/tools')
  const old={version:'1.0.0',tag:'jts-1.0.0'},next={version:'1.1.0'}
  const pom='<artifactId>jts-core</artifactId>\n<version>1.0.0</version>'
  writeFileSync(dir+'/pom.xml',pom)
  writeFileSync(dir+'/tools/jts-releases.json','[]')
  writeFileSync(dir+'/tools/jts-lock.json',JSON.stringify(old))
  stageRelease(dir,old,next)
  assert.deepEqual(JSON.parse(readFileSync(dir+'/tools/jts-releases.json')),[old])
  assert.equal(readFileSync(dir+'/pom.xml','utf8'),withVersion(pom,next.version))
  assert.throws(()=>stageRelease(dir,old,next))
  assert.throws(()=>stageRelease(dir,next,old))
})
