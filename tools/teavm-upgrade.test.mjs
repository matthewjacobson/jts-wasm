import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {artifacts,changes,current,discover,latestCompiler,proposal,validateCompiler} from './teavm-upgrade.mjs'
import {checkReport,knownFailure} from './teavm-verify.mjs'
import {submit} from './upgrade-pr.mjs'

const candidate={...current,version:'999.0.0'}
const gates={jts:'a'.repeat(40),stableResult:'success',snapshotResult:'success',run:'https://example.org/run',rehearsal:false}
const metadata=versions=>versions.map(v=>'<version>'+v+'</version>').join('')
const catalogs=versions=>Object.fromEntries(artifacts.map(key=>[key,metadata(versions)]))

test('TeaVM discovery waits for all modules, ignoring partial and prerelease publications',()=>{
  const versions=catalogs(['1.0.0','1.0.9','1.0.10','1.1.0-RC1','2.0.0-SNAPSHOT'])
  versions.core+=metadata(['1.1.0'])
  assert.equal(latestCompiler(versions,'1.0.0'),'1.0.10')
  assert.throws(()=>latestCompiler({...versions,classlib:metadata(['1.0.9'])},'1.0.0'))
  assert.equal(discover(()=>metadata([current.version])),null)
  const pin=discover(url=>url.endsWith('.xml')?metadata([current.version,candidate.version]):Buffer.from(url))
  for(const key of artifacts){
    const url='https://repo.maven.apache.org/maven2/org/teavm/teavm-'+key+'/999.0.0/teavm-'+key+'-999.0.0.jar'
    assert.equal(pin[key],createHash('sha256').update(url).digest('hex'))
  }
})

test('invalid pins, failed checks and rehearsals cannot create an upgrade',()=>{
  for(const pin of [current,{...candidate,version:'999.0.0-dev'},{...candidate,core:'invalid'},{...candidate,extra:'bad'}])
    assert.throws(()=>validateCompiler(pin))
  for(const bad of [{rehearsal:true},{stableResult:'failure'},{snapshotResult:'skipped'},{jts:'main'}])
    assert.throws(()=>proposal(candidate,{...gates,...bad}))
  assert(!knownFailure('connection refused'))
  assert(!knownFailure('java.lang.NullPointerException'))
  assert(knownFailure('java.lang.NullPointerException at org.teavm.backend.wasm.generate.methods.WasmCodeGenerator.visit('))
})

test('candidate and draft share a bounded change set, with one-time patch removal',()=>{
  const plan=proposal(candidate,gates)
  assert.deepEqual(plan.files,changes(candidate))
  const files=plan.files
  const removals=current.version==='0.17.1'?['tools/snapshot-twkb.mjs','bench/upstream/twkb/null-array.patch']:[]
  assert.deepEqual(Object.keys(files).sort(),['pom.xml','NOTICE','tools/teavm-lock.json',...removals].sort())
  for(const path of removals)assert.equal(files[path],null)
  assert.equal(files['pom.xml'].replace('999.0.0',current.version),readFileSync('pom.xml','utf8'))
  assert.deepEqual(JSON.parse(files['tools/teavm-lock.json']),candidate)
  assert.match(files.NOTICE,/TeaVM 999\.0\.0 attribution/)
  const ctx={repo:'org/repo',base:'main',sha:'base'}
  let pr,tree
  function api(method,path,data){
    if(path.startsWith('/pulls?'))return pr?[pr]:[]
    if(path==='/git/ref/heads/main')return {object:{sha:'base'}}
    if(path.startsWith('/git/matching-refs/'))return []
    if(path==='/git/commits/base')return {tree:{sha:'old'}}
    if(path==='/git/trees'){tree=data.tree;return {sha:'new'}}
    if(path==='/git/commits')return {sha:'head'}
    if(path==='/git/refs')return {}
    if(path==='/pulls'){
      assert.equal(data.draft,true)
      pr={...data,head:{ref:data.head,repo:{full_name:ctx.repo}},html_url:'https://example.org/pr'}
      return pr
    }
    assert.fail(method+' '+path)
  }
  assert.equal(submit(api,ctx,plan).status,'created')
  assert.deepEqual(tree.filter(item=>item.sha===null).map(item=>item.path),removals)
  pr.state='closed'
  assert.equal(submit(api,ctx,plan).status,'already proposed')
  assert.throws(()=>submit(api,{...ctx,sha:'stale'},{...plan,branch:'other'}),/advanced/)
})

test('matrix evidence must match the compiler, archive, JTS and three worker pools',()=>{
  const report={version:'1.20.0',teavm:candidate.version,jtsSourceEdits:0,sha256:'a'.repeat(64)}
  const tests={version:report.version,sha256:report.sha256}
  const rows=['chromium','webkit','firefox'].map(browser=>({...tests,browser,worker:true,pool:true}))
  checkReport(report,tests,rows,candidate.version)
  assert.throws(()=>checkReport(report,tests,rows,current.version))
  assert.throws(()=>checkReport(report,{...tests,sha256:'other'},rows,candidate.version))
  assert.throws(()=>checkReport(report,tests,rows.slice(1),candidate.version))
  assert.throws(()=>checkReport({...report,jtsSourceEdits:1},tests,rows,candidate.version))
})
