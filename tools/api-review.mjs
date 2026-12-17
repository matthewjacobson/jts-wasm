// Compare public Java descriptors before compiling patched sources. Compare
// generated JS aliases separately because a new overload can rename an old one.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {jar,lock,version} from './bindings.mjs'
import assert from 'node:assert/strict'

const read=p=>readFileSync(p,'utf8')
const json=p=>JSON.parse(read(p))
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const out='target/upgrade'
mkdirSync(out,{recursive:true})
const save=(file,value)=>writeFileSync(out+'/'+file+'.json',JSON.stringify(value,null,2)+'\n')
function delta(old,next){
  const added=[],removed=[],changed=[]
  for(const [id,was] of old){
    if(!next.has(id))removed.push(id)
    else if(next.get(id)!==was)changed.push({id,was,now:next.get(id)})
  }
  for(const id of next.keys())if(!old.has(id))added.push(id)
  return {before:old.size,after:next.size,added,removed,changed}
}
function scan(path,expected){
  assert.equal(hash(path),expected,'Unexpected JTS binary')
  const rows=execFileSync('java',['-cp',path,'tools/Scan.java'],{encoding:'utf8'}).trimEnd().split(/\r?\n/)
  const methods=new Map(),types=new Map()
  for(const row of rows){
    const [kind,owner,name,result,params,deprecated]=row.split('\t')
    if(kind==='type')types.set(owner,name)
    else methods.set(owner+'.'+name+'('+params+')',[kind,result,deprecated].filter(Boolean).join(' '))
  }
  return {types,methods}
}

if(process.argv.includes('--history')||process.argv.includes('--candidate')){
  const history=process.argv.includes('--history')
  const previous=history?{version:'1.19.0',jar:'dbb8644cf324123d06c27aa982f570811e10b4cb1f2aef893b00de237d33efc0'}:lock
  const next=history?lock:json('target/candidate-lock.json')
  const path='target/readiness/jts-core-1.19.0.jar'
  if(history&&!existsSync(path)){
    mkdirSync('target/readiness',{recursive:true})
    execFileSync('curl',['--fail','--silent','--show-error','--max-time','120','-o',path,
      'https://repo.maven.apache.org/maven2/org/locationtech/jts/jts-core/1.19.0/jts-core-1.19.0.jar'])
  }
  const a=scan(history?path:'target/upgrade/pinned.jar',previous.jar)
  const b=scan(history?jar:'target/upgrade/candidate.jar',next.jar)
  const report={previous,next,types:delta(a.types,b.types),methods:delta(a.methods,b.methods)}
  console.log(previous.version,'→',next.version)
  for(const key of ['types','methods']){
    const {before,after,added,removed,changed}=report[key]
    console.log(key,{before,after,added:added.length,removed:removed.length,changed:changed.length})
  }
  save(history?'history':'upstream',report)
}else{
  const baseline='tools/api-baseline.tsv'
  const rows=new Map()
  for(const profile of ['native','analysis','core','standard']){
    const root='target/'+profile+'/'
    assert.equal(json(root+'documentation.json').version,version)
    for(const m of json(root+'inventory.json'))if(m.path){
      const id=m.owner+'.'+m.name+'('+m.params.join(',')+')'
      const descriptor=[m.kind,m.result,m.path].join(' ')
      const row=rows.get(id)??new Map()
      row.set(profile,descriptor)
      rows.set(id,row)
    }
  }
  const snapshot=new Map([...rows].map(([id,profiles])=>{
    const groups=Object.groupBy([...profiles],([,d])=>d)
    return [id,Object.entries(groups).map(([d,ps])=>ps.map(([p])=>p[0]).join('')+' '+d).join('|')]
  }))
  const file=[...snapshot].map(row=>row.join('\t')).sort().join('\n')+'\n'
  writeFileSync(out+'/api.tsv',file)
  const before=new Map(read(baseline).trimEnd().split(/\r?\n/).map(line=>line.split('\t')))
  const report=delta(before,snapshot)
  save('generated',{version,...report})
  console.log('Generated signatures',snapshot.size,'added',report.added.length,'removed',report.removed.length,'changed',report.changed.length)
  assert.equal(report.removed.length+report.changed.length+report.added.length,0,
    'Review target/upgrade/generated.json and update tools/api-baseline.tsv only after compatibility review')
}
