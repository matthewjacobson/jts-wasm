// A coverage percentage can hide one lost method behind a new overload.
// Review exact declarations and the resulting JS changes before promotion.
import {isDeepStrictEqual} from 'node:util'
import {compare} from './upstream-audit.mjs'

// Only new methods on an already reviewed, public receiver can reuse this
// proof. Hidden parameters and new constructors still need explicit review.
function factoryEvidence(item,version,policy,helpers,approved){
  if(item.kind!=='instance'||!item.path||item.adapter!=='package factory')return
  const current=helpers?.releases.find(r=>r.version===version)
  const previous=approved?.releases.filter(r=>r.version.localeCompare(version,'en',{numeric:true})<0).at(-1)
  const contract=current?.contracts.find(c=>c.type===item.owner&&c.hidden===false&&c.users.includes(item.id))
  if(!contract||!previous)return
  const {name,type,dependency}=contract
  const prior=previous.contracts.find(c=>c.name===name&&c.type===type&&c.hidden===false&&c.dependency===dependency)
  const key='values.'+name
  if(!prior||!dependency||!approved.signatures[key]||
     helpers.signatures[key]!==approved.signatures[key]||
     !prior.users.some(id=>policy.adapters['package factory']?.includes(id)))return
  return {version,id:item.id,previous:previous.version,factory:key,dependency}
}

export function review(results,policy,{matrix=false,comparePins=false,helpers,approved}={}){
  const verifiedAdapters=[]
  const issues=[], transitions=[], releases=[]
  const seen=new Set()
  for(const {api,report:{version}} of results){
    const exclusions=[],adapters=[]
    for(const item of api){
      const {id,path,reason,adapter}=item
      if(reason){
        exclusions.push({id,reason})
        seen.add(reason+' '+id)
        if(!policy.exclusions[reason]?.includes(id))issues.push({version,id,problem:'unreviewed exclusion',reason})
      }
      if(adapter){
        adapters.push({id,path,adapter})
        seen.add(adapter+' '+id)
        if(!policy.adapters[adapter]?.includes(id)){
          const evidence=factoryEvidence(item,version,policy,helpers,approved)
          if(evidence)verifiedAdapters.push(evidence)
          else issues.push({version,id,problem:'unreviewed adapter',adapter})
        }
      }
    }
    releases.push({version,exclusions,adapters})
  }
  if(matrix){
    for(const groups of [policy.exclusions,policy.adapters]){
      for(const [key,ids] of Object.entries(groups))for(const id of ids){
        if(!seen.has(key+' '+id))issues.push({id,problem:'stale review entry',key})
      }
    }
  }
  // A development trial compares two pins. Only the complete release
  // matrix can tell whether a policy entry for an older pin is stale.
  if(matrix||comparePins){
    for(let i=1;i<results.length;i++){
      const t=compare(results[i-1],results[i])
      transitions.push(t)
      const allowed=policy.transitions[t.from+' -> '+t.to]
      const flag=(id,problem)=>issues.push({from:t.from,to:t.to,id,problem})
      for(const id of t.removed)if(!allowed?.removed?.includes(id))flag(id,'removed declaration')
      for(const {id,before,after} of t.changed){
        if(before.path&&!after.path)flag(id,'lost support')
        else if(before.path&&after.path&&before.path!==after.path&&
          !allowed?.aliases?.some(([key,a,b])=>key===id&&a===before.path&&b===after.path))flag(id,'changed alias')
        // Report return type, inheritance, field mutability and callback ABI
        // changes even when the public JS name remains the same.
        if(before.explicitPath&&after.path&&before.explicitPath!==after.explicitPath)flag(id,'changed explicit alias')
        const shape=({path,explicitPath,reason,deprecated,adapter,...rest})=>JSON.parse(JSON.stringify(rest))
        if(!isDeepStrictEqual(shape(before),shape(after))&&
          !allowed?.declarations?.some(change=>isDeepStrictEqual(change,{id,before:shape(before),after:shape(after)})))
          flag(id,'changed declaration')
      }
    }
  }
  return {passed:issues.length===0,issues,releases,transitions,verifiedAdapters}
}
