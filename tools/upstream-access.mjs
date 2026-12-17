// Only these helpers may use package access. Keep the semantic choices (names,
// intended overloads and the STRtree root cast) here. Never infer a replacement
// constructor by arity, or expose a new internal class just because it exists.
import factories from './jts-factories.json' with {type:'json'}
export const accessArgs=factories.map(f=>'--access='+f.type)

export function factoryPlan({methods,bases,access}){
  const plan=[]
  for(const {name,type,hidden=false,params,root} of factories){
    const needed=hidden ? methods.some(m=>m.params.includes(type)) : bases.has(type)
    if(!needed)continue
    const found=access.get(type)
    const fail=reason=>{throw Error('Review jts.values.'+name+' ('+type+'): '+reason)}
    if(!found||found.visibility!==(hidden?'package':'public')||found.abstract)
      fail('missing type or changed class visibility/abstractness')
    if(!hidden&&found.constructors.some(c=>c.visibility==='public'))
      fail('public constructor available')
    let dependency
    if(root){
      const owner='index.strtree.AbstractSTRtree',result='index.strtree.AbstractNode'
      if(!found.bases.includes(result)||!bases.get(params.tree)?.includes(owner)||
        !methods.some(m=>m.owner===owner&&m.kind==='instance'&&m.name==='getRoot'&&
          m.params.length===0&&m.result===result))fail('changed getRoot contract')
      dependency=owner+'.getRoot() -> '+result
    }else{
      const signature=Object.values(params).join(',')
      const visibility=hidden?'public':'package'
      dependency=visibility+' '+type+'('+signature+')'
      if(!found.constructors.some(c=>c.visibility===visibility&&c.signature===signature))
        fail('expected '+dependency+', found '+JSON.stringify(found.constructors))
    }
    const erased=Object.fromEntries(Object.entries(params).map(([k,t])=>[k,t.split('<')[0]]))
    plan.push({name,type,hidden,params:erased,dependency,
      expression:root?'(STRtree.STRtreeNode) tree.getRoot()':undefined})
  }
  return plan
}
