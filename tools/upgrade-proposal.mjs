// The writer reads candidate output as data only. Only an additive, validated
// alias ledger may join the three files reconstructed from the discovery pin.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {reviewSuite} from '../bench/upstream/summary.mjs'
import {validatePin} from './upgrade-discovery.mjs'
import {releaseChanges} from './stage-jts.mjs'

const json=path=>JSON.parse(readFileSync(path))
const count=n=>{assert(Number.isSafeInteger(n)&&n>=0);return n}
const code=value=>'`'+String(value).replace(/[`@\r\n\x00-\x1f]/g,' ').slice(0,280)+'`'
const digest=data=>createHash('sha256').update(data).digest('hex')

export function candidateFailures(tests){
  // Every new release has unapproved inventory hashes. All execution failures
  // still block the package, including blocked fixture replays.
  return reviewSuite(tests,null,true).filter(msg=>!/^\w+ (inventory|outcome)SHA256 requires review$/.test(msg))
}

export function checkAliases(old,next,version){
  assert.deepEqual(Object.keys(next).sort(),['both','direct','single'])
  const ids=[...next.single,...Object.keys(next.both),...Object.keys(next.direct)]
  assert.equal(ids.length,new Set(ids).size)
  const singles=new Set(next.single)
  for(const id of ids)assert.match(id,/^(instance|static|new) [\w.$]+\([\w.$,\[\]]*\)$/)
  for(const suffix of Object.values(next.direct))assert.match(suffix,/^\d+[\w$]*$/)
  for(const [id,pair] of Object.entries(next.both)){
    assert(Array.isArray(pair)&&pair.length===2)
    assert.match(pair[1],/^\d+[\w$]*$/)
    if(!Object.hasOwn(old.both,id))assert.equal(pair[0],version)
  }
  for(const id of old.single)assert(singles.has(id)||Object.hasOwn(next.both,id),'Lost alias '+id)
  for(const key of ['direct','both'])for(const [id,value] of Object.entries(old[key]))assert.deepEqual(next[key][id],value)
}

export function proposal({root='.',dir,pin,links={},verified=false}){
  const previous=json(root+'/tools/jts-lock.json')
  validatePin(pin,previous.version)
  const {version}=pin
  const files=releaseChanges(root,previous,pin)
  const read=name=>existsSync(dir+'/evidence/'+name+'.json')?json(dir+'/evidence/'+name+'.json'):null
  if(read('pin'))assert.deepEqual(read('pin'),pin)
  const review=read('review'),scan=read('upstream'),report=read('report'),consumer=read('consumer'),suite=read('suite')
  const impact=review?.compatibility.at(-1),delta=review?.transitions.at(-1)
  if(scan){
    assert.deepEqual(scan.previous,previous)
    assert.deepEqual(scan.next,pin)
  }
  for(const t of [impact,delta])if(t){
    assert.equal(t.from,previous.version)
    assert.equal(t.to,version)
  }
  const lines=['Bumps JTS Core from **'+previous.version+'** to **'+version+'**. The npm version and review baselines are unchanged.','']
  if(verified){
    const pkg=dir+'/packages/'
    assert.deepEqual(json(pkg+'manifest.json'),{previous:previous.version,pin,report,reproduced:true,approved:false})
    assert(scan&&impact&&delta&&consumer?.rollback.verified)
    assert.equal(report.version,version)
    assert.equal(report.jar,pin.jar)
    assert.equal(report.sources,pin.sources)
    assert.equal(report.jtsSourceEdits,0)
    assert.match(report.file,/^[a-z0-9][a-z0-9.-]+\.tgz$/)
    const bytes=readFileSync(pkg+report.file)
    assert.equal(bytes.length,report.bytes)
    assert.equal(digest(bytes),report.sha256)
    assert.equal(readFileSync(pkg+'SHA256SUMS','utf8'),report.sha256+'  '+report.file+'\n')
    assert.equal(suite.sha256,report.sha256)
    assert.equal(suite.tests,pin.tests)
    assert.equal(suite.jar,pin.jar)
    assert.equal(suite.version,version)
    assert.deepEqual(candidateFailures(suite),[])
    const aliases=read('jts-aliases')
    checkAliases(json(root+'/tools/jts-aliases.json'),aliases,version)
    files['tools/jts-aliases.json']=JSON.stringify(aliases,null,2)+'\n'
    lines.push('### Verified private npm candidate','',
      (links.packages?'[Download package and checksums]('+links.packages+') · ':'')+code(report.file)+' · '+count(report.bytes)+' bytes',
      ...(links.reference?['[Download offline API reference and Vite test reports]('+links.reference+')']:[]),
      '', 'SHA-256 '+code(report.sha256),'',
      'Two builds produced identical tarballs. Installation, strict TypeScript, JVM bulk and decimal checks, Chromium, Firefox, WebKit, worker and pool tests passed.',
      '', 'Upstream tests passed '+count(suite.standard.wasmPassed)+'/'+count(suite.standard.total)+' standard XML cases and '+
      count(suite.core.wasmPassed)+'/'+count(suite.core.executed)+' regular Core tests. '+suite.core.skipped.length+' skipped. '+
      suite.additional.failures.length+' additional failures shared with the JVM. '+count(suite.replay.wasmPassed)+'/'+count(suite.replay.total)+' package replays passed.',
      '', 'After extracting the artifact, run `sha256sum -c SHA256SUMS` before installing the tarball locally.','')
  }else lines.push('**Verification incomplete.** No verified package is attached. Inspect the failing step and rerun verification before merging.','')
  lines.push('### Compatibility and migration','')
  if(scan)lines.push('Java callable signatures gained '+scan.methods.added.length+', lost '+scan.methods.removed.length+' and changed '+scan.methods.changed.length+'.','')
  if(impact){
    lines.push('Of '+count(impact.paths)+' existing JavaScript paths, '+impact.lostPaths.length+' disappeared. TypeScript rejected '+
      impact.incompatibleCalls.length+' of '+count(impact.checkedCalls)+' changed calls. API items awaiting review total '+review.issues.length+'.','')
    if(report)lines.push('Generated '+count(report.coverage.callable.exposed)+' of '+count(report.coverage.callable.total)+' calls.','')
    const affected=new Set(impact.incompatibleCalls.map(p=>p.path))
    const changes=impact.declarations.filter(d=>affected.has(d.path)&&d.after.length)
    for(const d of changes.slice(0,8)){
      const retired=d.before.filter(signature=>!d.after.includes(signature))
      lines.push('- Update '+code(d.path)+' to match the new declaration.',
        '  - Previous '+retired.slice(0,2).map(code).join(' or '),
        '  - Candidate '+d.after.slice(0,2).map(code).join(' or ')+(d.after.length>2?' (more overloads in the report)':''))
    }
    const helpers=read('helpers')?.releases.find(r=>r.version===version)
    for(const c of helpers?.contracts??[]){
      if(helpers.added.includes('values.'+c.name))
        lines.push('- Use '+code('jts.values.'+c.name+'(...)')+' to construct '+code(c.type)+' for '+code(c.users[0])+'.')
    }
    if(impact.lostPaths.length)lines.push('- Replace or remove references to '+impact.lostPaths.slice(0,12).map(code).join(', ')+
      (impact.lostPaths.length>12?' and '+(impact.lostPaths.length-12)+' more paths.':'.')+' Check upstream semantics before choosing a replacement.')
    for(const r of impact.removals.filter(m=>m.impact==='signature removed, name retained'&&!affected.has(m.path)).slice(0,6))
      lines.push('- Check overload selection for '+code(r.path)+'. JTS removed '+code(r.id)+'. The JS name remains available.')
    for(const issue of review.issues.filter(i=>i.problem!=='removed declaration').slice(0,8))
      lines.push('- Review '+code(issue.problem)+' for '+code(issue.id)+'.')
    if(!affected.size&&!impact.lostPaths.length)lines.push('No incompatible call or missing path was detected in the generated probes.')
  }else if(scan)lines.push('Bindings did not complete. Inspect these removed Java calls before retrying.',
    ...scan.methods.removed.slice(0,8).map(id=>'- '+code(id)))
  else lines.push('No completed binary comparison. Verify the release archives and rerun the candidate build.')
  if(consumer){
    const failures=Object.entries(consumer.candidate.js).filter(([,v])=>v!=='passed')
    lines.push('', 'Previous consumer checks recorded '+failures.length+' JS '+(failures.length===1?'failure':'failures')+' and '+
      consumer.candidate.typescript.consumerErrors.length+' TypeScript diagnostics outside the path inventory. Local rollback '+(consumer.rollback.verified?'passed.':'failed.'),
      ...failures.map(([test,msg])=>'- '+code(test)+' reported '+code(msg)))
  }
  lines.push('','### Before merging','',
    '- [ ] Inspect the API diff and migrate affected callers. Review exact exceptions in `tools/jts-review.json` and decide the npm version impact.',
    '- [ ] Run `npm run test:jts:matrix`, check `npm run record:jts:aliases -- --check` and review the helper contracts.',
    '- [ ] '+(suite?'Review the new test inventory in `suite.json`':'Complete candidate verification and inspect the new test inventory')+
      ' before recording `results/jts-tests/'+version+'.json`. Run `npm run test:jts:suite -- --strict` and normal PR checks.',
    '', ['[Upstream sources](https://github.com/locationtech/jts/tree/'+version+')',
    ...['evidence','run'].filter(k=>links[k]).map(k=>'['+(k==='run'?'CI run':'Compatibility reports')+']('+links[k]+')')].join(' · '))
  const body=lines.join('\n')
  assert(body.length<60000)
  return {files,title:'Upgrade JTS Core to '+version,body,branch:'codex/jts-'+version,verified}
}
