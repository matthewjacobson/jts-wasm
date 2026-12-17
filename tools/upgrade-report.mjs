import {replay} from './upstream-replay.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {compatibility} from './upstream-compatibility.mjs'
import {compare} from './upstream-audit.mjs'
import {review} from './upstream-review.mjs'

const root=resolve(process.argv[2])
assert.equal(dirname(root),resolve('target/jts-upgrade'))
const read=file=>readFileSync(file,'utf8')
const json=file=>JSON.parse(read(file))
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const save=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+'\n')
const steps=json(root+'/steps.json')
const builds=steps.map(({pin,prior,newFactories,helpersAdded},i)=>{
  assert.deepEqual(prior,steps.slice(0,i).map(s=>s.pin.version))
  const dir=root+'/target/jts-build/'+pin.version
  const {report,stage,archiveFile}=json(dir+'/candidate.json')
  assert.equal(hash(archiveFile),report.sha256)
  assert.equal(report.version,pin.version)
  assert.equal(report.jar,pin.jar)
  assert.equal(report.sources,pin.sources)
  assert.equal(report.jtsSourceEdits,0)
  const {issues,verifiedAdapters}=json(dir+'/review.json')
  return {report,stage,archiveFile,api:json(stage+'/api.json'),types:read(stage+'/index.d.ts'),
    prior,newFactories,helpersAdded,issues,verifiedAdapters}
})

const summary={baseline:builds[0].report.version,approved:false,
  builds:builds.map(({report,prior,newFactories,helpersAdded})=>({pin:steps[prior.length].pin,prior,
    sha256:report.sha256,coverage:report.coverage.callable,jtsSourceEdits:report.jtsSourceEdits,newFactories,helpersAdded})),transitions:[]}
for(let i=1;i<builds.length;i++){
  const old=builds[i-1],next=builds[i]
  const delta=compare(old,next)
  const scan=json(root+'/target/upgrade/'+delta.to+'.json')
  assert.equal(scan.previous.jar,old.report.jar)
  assert.equal(scan.next.jar,next.report.jar)
  const additions=new Set(delta.added)
  const calls=next.api.filter(m=>additions.has(m.id)&&['instance','static','new'].includes(m.kind))
  const transition=review([old,next],{exclusions:{},adapters:{},transitions:{}},{comparePins:true})
    .issues.filter(issue=>issue.from)
  const issues=[...next.issues,...transition]
  const impact=compatibility(old,next,delta)
  const {candidate,rollback}=replay(root,old,next)
  const counts={added:delta.added.length,newCalls:calls.length,newCallsExposed:calls.filter(m=>m.path).length,
    removed:delta.removed.length,changed:delta.changed.length,review:issues.length}
  const needsFactory=steps[i].needsFactory
  const prior=json(root+'/target/upgrade/'+delta.to+'-prior/inventory.json')
  const exposed=new Set(prior.filter(m=>m.path).map(m=>m.kind+' '+m.owner+'.'+m.name+'('+m.params.join(',')+')'))
  counts.newCallsPriorFactories=calls.filter(m=>exposed.has(m.id)).length
  counts.survivingCalls=old.api.filter(m=>m.path&&['instance','static','new'].includes(m.kind)&&!delta.removed.includes(m.id)).length
  counts.aliasChanges=issues.filter(i=>i.problem.includes('alias')).length
  const item={...impact,counts,needsFactory,verifiedAdapters:next.verifiedAdapters,issues,candidate,rollback}
  console.log(delta.from,'->',delta.to,counts,candidate,'rollback passed')
  summary.transitions.push(item)
  save(root+'/summary.json',summary)
}
save(dirname(root)+'/summary.json',summary)
