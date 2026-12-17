// The approved catalogs, never scan order or a previous local build, determine
// which signature owns a short name. Keep retired names reserved as well.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const call=m=>m.path&&['new','instance','static'].includes(m.kind)
const signature=m=>m.kind+' '+m.owner+'.'+m.name+'('+m.params.join(',')+')'
const safe=t=>t.replaceAll('.','_').replaceAll('[]','Array')

// A bare path remains the natural dispatcher when a second overload appears.
// Track the extra direct entry separately, so callers can bypass dispatch.
export function history(catalogs){
  const names=new Map()
  for(const {version,api} of catalogs)for(const m of api.filter(call)){
    const bare=m.owner+'.'+m.name
    const raw=m.explicitPath??m.path
    assert(raw.startsWith(bare),m.id)
    const suffix=raw.slice(bare.length)
    const record=names.get(m.id)??{natural:m.path===bare}
    if(suffix){
      assert(!record.suffix||record.suffix===suffix,'Conflicting aliases for '+m.id)
      record.suffix=suffix
      record.since??=version
    }
    names.set(m.id,record)
  }
  // Compact, deterministic, source-controlled data. Singletons need only an ID.
  const single=[],direct={},both={}
  for(const id of [...names.keys()].sort()){
    const {natural,suffix}=names.get(id)
    if(!suffix)single.push(id)
    else if(natural)both[id]=[names.get(id).since,suffix]
    else direct[id]=suffix
  }
  return {single,direct,both}
}

export function planAliases(groups,{single,direct,both},version){
  const natural=new Set([...single,...Object.keys(both)])
  const fixed={...direct}, reserved=new Map(), result=new Map()
  for(const [id,[since,suffix]] of Object.entries(both)){
    if(version.localeCompare(since,'en',{numeric:true})>=0)fixed[id]=suffix
  }
  for(const [id,suffix] of Object.entries(fixed)){
    const path=id.slice(id.indexOf(' ')+1,id.indexOf('('))+suffix
    assert(!reserved.has(path),'Conflicting alias '+path)
    reserved.set(path,id)
  }
  for(const path of Object.keys(groups)){
    assert(!reserved.has(path),'New method collides with reserved alias '+path)
    reserved.set(path,null)
  }
  for(const [bare,group] of Object.entries(groups)){
    for(const m of group){
      const id=signature(m), n=m.params.length
      let suffix=fixed[id]
      if(!suffix&&group.length>1){
        const same=group.filter(o=>o.params.length===n)
        const unique=same.length===1||(!m.adapter&&same.filter(o=>!o.adapter).length===1)
        const simple=o=>o.params.map(t=>safe(t.split('.').at(-1))).join('_')
        suffix=String(n)
        if(!unique||reserved.has(bare+suffix)){
          suffix+='_'+simple(m)
          if(reserved.has(bare+suffix)||same.some(o=>o!==m&&simple(o)===simple(m)))
            suffix+='_'+createHash('sha256').update(id).digest('hex').slice(0,12)
        }
        assert(!reserved.has(bare+suffix),'Duplicate alias '+bare+suffix)
        reserved.set(bare+suffix,id)
      }
      result.set(m,{key:m.name+(suffix??''),natural:natural.has(id)&&!!suffix})
    }
  }
  return result
}
