// Compare the actual generated declarations. Rebind the old call expressions
// inside the new engine's type space so opaque handles keep the same brand.
import ts from 'typescript'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'

function lookup(source){
  const file=ts.createSourceFile('engine.d.ts',source,ts.ScriptTarget.Latest,true)
  const jts=file.statements.filter(d=>ts.isInterfaceDeclaration(d)&&d.name.text==='Engine')
    .flatMap(d=>[...d.members]).find(m=>m.name?.text==='jts')
  assert(jts,'Missing Engine.jts')
  return path=>{
    let nodes=[jts]
    for(const part of path.split('.'))
      nodes=nodes.flatMap(m=>m.type?.members?.filter(n=>n.name?.text===part)??[])
    return nodes
  }
}
const text=node=>node.getText().replace(/\s+/g,' ')
function argument({type}){
  // Excess-property checking matters for inline callback implementations.
  if(ts.isTypeLiteralNode(type)&&type.members.every(m=>ts.isMethodSignature(m)))
    return '{'+type.members.map(m=>m.name.getText()+': null! as ('+text(type)+')['+JSON.stringify(m.name.text)+']').join(',')+'}'
  return 'null! as '+text(type)
}

function check(source,probes){
  if(!probes.length)return
  const options={strict:true,noEmit:true,skipLibCheck:true,target:ts.ScriptTarget.ES2022,types:[]}
  const host=ts.createCompilerHost(options)
  const name=resolve('compatibility.mts')
  const header=source.replace(/^export function /gm,'export declare function ')+"\ndeclare const oldClient: Engine['jts']\n"
  const start=header.split('\n').length-1
  const file=ts.createSourceFile(name,header+probes.map(p=>p.code).join('\n'),options.target,true)
  const load=host.getSourceFile
  host.getSourceFile=(path,...args)=>path===name?file:load(path,...args)
  const program=ts.createProgram([name],options,host)
  for(const d of ts.getPreEmitDiagnostics(program,file)){
    const line=file.getLineAndCharacterOfPosition(d.start).line
    const message=ts.flattenDiagnosticMessageText(d.messageText,' ')
    assert(d.file===file&&probes[line-start],message)
    probes[line-start].errors.push({code:d.code,message})
  }
}

export function compatibility(previous,next,delta){
  const before=lookup(previous.types),after=lookup(next.types)
  const prior=new Map(previous.api.map(m=>[m.id,m]))
  const paths=api=>new Set(api.flatMap(m=>[m.path,m.explicitPath].filter(Boolean)))
  const oldPaths=paths(previous.api),newPaths=paths(next.api)
  const lostPaths=[...oldPaths].filter(path=>!newPaths.has(path))
  const removals=delta.removed.map(id=>{
    const m=prior.get(id),path=m.explicitPath??m.path
    return {id,owner:m.owner??id.split(' ')[1],path,
      impact:!path?'previously excluded':newPaths.has(path)?'signature removed, name retained':'public path removed'}
  })
  const probes=[],declarations=[]
  const surface=nodes=>nodes.filter(ts.isMethodSignature).map(text)
  for(const path of oldPaths){
    const old=before(path),current=after(path)
    const was=surface(old),now=surface(current)
    if(!was.length||was.every(s=>now.includes(s)))continue
    declarations.push({path,before:was,after:now})
    for(const member of old.filter(ts.isMethodSignature)){
      if(now.includes(text(member)))continue
      const code='const call'+probes.length+': '+text(member.type)+' = oldClient.'+path+'('+member.parameters.map(argument).join(',')+')'
      probes.push({path,code,errors:[]})
    }
  }
  check(previous.types,probes)
  assert(!probes.some(p=>p.errors.length),'Generated probe failed on its own release: '+JSON.stringify(probes.find(p=>p.errors.length)))
  check(next.types,probes)
  return {from:delta.from,to:delta.to,paths:oldPaths.size,lostPaths,removals,
    removalGroups:Object.fromEntries(Object.entries(Object.groupBy(removals,m=>m.owner)).map(([owner,items])=>[owner,items.length])),
    declarations,checkedCalls:probes.length,incompatibleCalls:probes.filter(p=>p.errors.length)}
}
