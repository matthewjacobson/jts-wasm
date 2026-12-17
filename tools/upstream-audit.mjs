import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

// Compare the archive's actual class inventory with the generated catalog.
// Include excluded members in diffs so support cannot disappear silently.
export function catalog(stage,jar){
  const read=file=>JSON.parse(readFileSync(stage+'/'+file+'.json'))
  const {types,fields,callbacks}=read('surface')
  const api=[],keys=new Set()
  const classes=new Set(types.filter(t=>t.kind==='abstract').map(t=>t.owner))
  function add(id,item){
    assert(!keys.has(id),'Duplicate '+id)
    assert(!!item.path!==!!item.reason,'Missing or conflicting disposition for '+id)
    keys.add(id)
    api.push({id,...item})
  }
  for(const {owner,kind,bases,path,reason} of types)add('type '+owner,{kind:'type',type:kind,bases,path,reason})
  for(const field of fields)add('field '+field.owner+'.'+field.name, {kind:'field',...field})
  for(const [owner,methods] of Object.entries(callbacks)){
    const reason=methods[0].reason
    const kind=classes.has(owner)?'hook':'callback'
    add(kind+' '+owner,{kind,methods:methods.map(m=>[m.name,m.params,m.result]),
      ...reason?{reason}:{path:owner+'.implement'}})
  }
  for(const {kind,owner,name,result,params,path,naturalPath,reason,deprecated,adapter} of read('inventory')){
    add(kind+' '+owner+'.'+name+'('+params.join(',')+')',{kind,owner,name,result,path:naturalPath??path,reason,deprecated,adapter,
      ...naturalPath?{explicitPath:path}:{}})
  }
  const scan=execFileSync('java',['-cp',jar,'tools/Scan.java','--surface'],{encoding:'utf8'})
  const expected=new Set()
  for(const line of scan.trimEnd().split(/\r?\n/)){
    const [kind,owner,name,,params]=line.split('\t')
    if(kind==='hook'&&!callbacks[owner])continue
    const member=kind==='type'||kind==='callback'||kind==='hook'?'':'.'+name+(kind==='field'?'':'('+params+')')
    expected.add(kind+' '+owner+member)
  }
  assert.deepEqual(keys,expected,'Declared API missing from catalog')
  const coverage={}
  for(const [kind,items] of Object.entries(Object.groupBy(api,r=>r.kind))){
    const exposed=items.filter(r=>r.path).length
    coverage[kind]={exposed,total:items.length}
  }
  const exclusions=Object.groupBy(api.filter(r=>r.reason&&['instance','static','new','field'].includes(r.kind)),m=>m.reason)
  coverage.exclusions=Object.fromEntries(Object.entries(exclusions).map(([k,items])=>[k,items.length]))
  const callable=api.filter(m=>['static','instance','new'].includes(m.kind)&&m.reason!=='abstract constructor')
  const count=key=>Object.fromEntries(Object.entries(Object.groupBy(callable.filter(m=>m[key]),m=>m[key])).map(([k,v])=>[k,v.length]))
  coverage.callable={exposed:callable.filter(m=>m.path).length,total:callable.length,
    exclusions:count('reason'),adapters:count('adapter')}
  return {api,coverage}
}

export function compare(previous,next){
  const index=rows=>new Map(rows.map(m=>[m.id,m]))
  const a=index(previous.api),b=index(next.api)
  const added=[],removed=[],changed=[]
  for(const [id,before] of a){
    const after=b.get(id)
    if(!after)removed.push(id)
    else if(JSON.stringify(before)!==JSON.stringify(after))changed.push({id,before,after})
  }
  for(const id of b.keys())if(!a.has(id))added.push(id)
  return {from:previous.report.version,to:next.report.version,added,removed,changed}
}
