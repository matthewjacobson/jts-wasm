import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {latestStable,validatePin} from './upgrade-discovery.mjs'
import {proposal,checkAliases} from './upgrade-proposal.mjs'
import {submit,retryable} from './upgrade-pr.mjs'

const old={version:'1.9.0',jar:'a'.repeat(64),sources:'b'.repeat(64),tests:'c'.repeat(64)}
const pin={...old,version:'1.10.0',jar:'d'.repeat(64)}
const aliases={single:['static A.run()'],direct:{},both:{}}
const save=(file,value)=>writeFileSync(file,JSON.stringify(value))
const context={repo:'org/repo',base:'main',sha:'default'}
function fixture(){
  const root=mkdtempSync(tmpdir()+'/jts-draft-')
  for(const folder of ['tools','evidence','packages'])mkdirSync(root+'/'+folder)
  save(root+'/tools/jts-releases.json',[])
  save(root+'/tools/jts-lock.json',old)
  save(root+'/tools/jts-aliases.json',aliases)
  writeFileSync(root+'/pom.xml','<artifactId>jts-core</artifactId><version>1.9.0</version>')
  return {root,dir:root,pin}
}
test('stable discovery ignores prereleases and orders releases numerically',()=>{
  const xml=['1.9.0','1.10.0','1.11.0-RC1','1.12.0-SNAPSHOT','2.0.0-alpha'].map(v=>'<version>'+v+'</version>').join('')
  assert.equal(latestStable(xml,old.version),pin.version)
  assert.equal(latestStable(xml,pin.version),pin.version)
  assert.throws(()=>latestStable(xml,'2.0.0'))
  for(const bad of [old,{...pin,version:'2.0.0-SNAPSHOT'},{...pin,tests:'x'},{...pin,tag:'other'}])
    assert.throws(()=>validatePin(bad,old.version))
})
test('changes cannot drop a prior alias, inject a different file or move an overload',()=>{
  const next={single:[],direct:{},both:{'static A.run()':[pin.version,'0']}}
  checkAliases(aliases,next,pin.version)
  assert.throws(()=>checkAliases(aliases,{...next,both:{}},pin.version))
  assert.throws(()=>checkAliases(aliases,{...next,other:'file'},pin.version))
  assert.throws(()=>checkAliases(next,{...next,both:{'static A.run()':[pin.version,'1']}},pin.version))
})
test('partial results produce a diagnostic draft without an archive claim',()=>{
  const args=fixture()
  save(args.dir+'/evidence/upstream.json',{previous:old,next:pin,methods:{added:[],removed:['A.old()'],changed:[]}})
  const result=proposal(args)
  assert.deepEqual(Object.keys(result.files).sort(),['pom.xml','tools/jts-lock.json','tools/jts-releases.json'])
  assert.match(result.body,/Verification incomplete/)
  assert.match(result.body,/A\.old/)
  assert.doesNotMatch(result.body,/Download package/)
  assert.throws(()=>proposal({...args,verified:true}))
})
test('a verified PR binds the tarball and compatibility findings to the discovered pin',()=>{
  const args=fixture(),dir=args.dir
  const sha256=createHash('sha256').update('abc').digest('hex')
  const report={version:pin.version,jar:pin.jar,sources:pin.sources,bytes:3,file:'pkg.tgz',sha256,jtsSourceEdits:0,coverage:{callable:{exposed:1,total:1}}}
  const change={from:old.version,to:pin.version}
  const impact={...change,paths:1,lostPaths:[],removals:[],checkedCalls:1,incompatibleCalls:[{path:'A.run'}],
    declarations:[{path:'A.run',before:['run(): number'],after:['run(a: string): number']}]}
  const data={pin,report,'jts-aliases':aliases,upstream:{previous:old,next:pin,methods:{added:[],removed:[],changed:[]}},
    review:{issues:[],compatibility:[impact],transitions:[change]},
    consumer:{rollback:{verified:true},candidate:{js:{smoke:'passed'},typescript:{consumerErrors:[]}}},
    suite:{...pin,sha256,core:{skipped:[],wasmPassed:1,executed:1,failures:[],jvmFailures:[]},
      additional:{failures:[]},standard:{wasmPassed:1,jvmPassed:1,total:1,differences:[],unscored:[]},
      historical:{differences:[],unscored:[]},replay:{wasmPassed:1,total:1,failures:[]}}}
  for(const [k,v] of Object.entries(data))save(dir+'/evidence/'+k+'.json',v)
  save(dir+'/packages/manifest.json',{previous:old.version,pin,report,reproduced:true,approved:false})
  writeFileSync(dir+'/packages/pkg.tgz','abc')
  writeFileSync(dir+'/packages/SHA256SUMS',sha256+'  pkg.tgz\n')
  const render=()=>proposal({...args,verified:true,links:{packages:'https://example.test/archive',reference:'https://example.test/reference'}})
  const result=render()
  assert.match(result.body,/run\(a: string\)/)
  assert(result.body.includes(sha256)&&result.body.includes('https://example.test/archive'))
  assert(result.body.includes('https://example.test/reference'))
  assert.equal(Object.keys(result.files).length,4)
  writeFileSync(dir+'/packages/pkg.tgz','bad')
  assert.throws(render)
  writeFileSync(dir+'/packages/pkg.tgz','abc')
  save(dir+'/evidence/pin.json',old)
  assert.throws(render)
})

function mock(){
  const calls=[],pulls=[],refs=[],commits={default:{tree:{sha:'base'}}}
  function api(method,path,data){
    calls.push({method,path,data})
    if(path.startsWith('/pulls?'))return pulls
    if(path==='/git/ref/heads/main')return {object:{sha:'default'}}
    if(path.startsWith('/git/matching-refs/'))return refs
    if(method==='GET')return commits[path.split('/').at(-1)]
    if(path==='/git/trees')return {sha:JSON.stringify(data)}
    if(path==='/git/commits'){
      const sha='commit'+Object.keys(commits).length
      commits[sha]={tree:{sha:data.tree},parents:data.parents.map(sha=>({sha}))}
      return {sha}
    }
    if(path==='/git/refs')return refs.push({ref:data.ref,object:{sha:data.sha}})
    if(path.startsWith('/git/refs/')){
      assert.equal(data.force,false)
      refs[0].object.sha=data.sha
      pulls[0].head.sha=data.sha
      return {}
    }
    if(path==='/pulls'){
      pulls.push({...data,number:1,state:'open',user:{login:'github-actions[bot]'},head:{repo:{full_name:context.repo},sha:refs[0].object.sha,ref:data.head},base:{ref:data.base}})
      return pulls[0]
    }
    if(path==='/pulls/1')return Object.assign(pulls[0],data)
    assert.fail(path)
  }
  return {api,calls,pulls,refs}
}
test('one draft per release, preserving closed PRs, hand edits and unrelated branches',()=>{
  const plan=proposal(fixture())
  const {api,calls,pulls,refs}=mock()
  assert.equal(submit(api,context,plan).status,'created')
  assert(pulls[0].draft&&retryable(pulls[0]))
  assert.equal(pulls[0].head.ref,'codex/jts-1.10.0')
  const writes=()=>calls.filter(c=>c.method!=='GET').length
  const n=writes()
  submit(api,context,plan)
  pulls[0].body+=' notes'
  submit(api,context,{...plan,verified:true})
  pulls[0].state='closed'
  submit(api,context,plan)
  assert.equal(writes(),n)
  pulls.length=0
  refs[0].object.sha='default'
  assert.throws(()=>submit(api,context,plan))
  assert.throws(()=>submit(mock().api,{...context,sha:'stale'},plan))
})
test('failed verification can be upgraded once on an untouched diagnostic PR',()=>{
  const {api,pulls}=mock()
  const plan=proposal(fixture())
  submit(api,context,plan)
  const ready={...plan,body:'Verified package',verified:true,files:{...plan.files,'tools/jts-aliases.json':'{}'}}
  assert.equal(submit(api,context,ready).status,'updated')
  assert.equal(submit(api,context,ready).status,'already proposed')
  assert.equal(pulls.length,1)
  assert(!retryable(pulls[0]))
})
