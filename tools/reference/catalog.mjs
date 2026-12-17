import assert from 'node:assert/strict'
import ts from 'typescript'
import {resolve} from 'node:path'
import {read,json} from './package.mjs'

const text = node => node.getText().replace(/\s+/g,' ')
const members = node => node.members ?? node.type?.members ??
  node.type?.types?.flatMap(t=>t.members ? [...t.members]:[]) ?? []
const named = (nodes,name) => nodes.filter(node=>node.name?.text===name)
const declaration = node => text(node).replace(/^export (declare )?(function )?/,'')
const args = node => node.parameters.map(text).join(', ')
const shape = node => node.parameters.map(p=>text(p.type).replace('Int8Array | Uint8Array','Int8Array')).join(',')
const docs = node => {
  const raw = node.jsDoc?.at(-1)?.getText().slice(3,-2).replace(/^\s*\* ?/gm,'').trim() ?? ''
  const url = raw.match(/@see \[JTS [^\]]+\]\((https:\/\/locationtech\.github\.io\/jts\/javadoc\/[^\s]+)\)$/m)
  return {doc:raw.replace(url?.[0]??'','').trim(),url:url?.[1]}
}
function exported(file) {
  const source = ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true)
  assert.equal(source.parseDiagnostics.length,0,'Cannot parse '+file)
  return source.statements.filter(n=>ts.isExportDeclaration(n)||n.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword))
}

export function catalog({pkg,root,report}) {
  const file = path => root+'/'+pkg.exports[path]
  const api = json(file('./api.json'))
  const entry = exported(resolve(root,pkg.types))
  const stars = entry.filter(d=>ts.isExportDeclaration(d) && !d.exportClause)
  assert.equal(stars.length,1,'Review engine re-exports')
  const engine = exported(resolve(root,stars[0].moduleSpecifier.text.replace(/\.js$/,'.d.ts')))
  const engineMembers = named(engine,'Engine').flatMap(members)
  const [jts] = named(engineMembers,'jts')
  function lookup(path) {
    let node = jts
    for (const part of path.split('.')) {
      const matches = named(members(node),part)
      assert.equal(matches.length,1,'Expected one declaration at '+path)
      node = matches[0]
    }
    return node
  }
  const pages = new Map(), mapped = new Set(), types = new Map()
  function page(path,kind,info={}) {
    assert(!pages.has(path),'Duplicate page '+path)
    const data = {path,kind,...info,items:[]}
    pages.set(path,data)
    return data
  }
  const rows = api.filter(m=>m.path)
  for(const row of rows.filter(m=>m.kind==='type')) {
    const node = lookup(row.path)
    const [prototype] = named(members(node),'prototype')
    const type = text(prototype.type)
    const instance = named(engine,type).flatMap(members)
    const info = page(row.path,row.type,{...docs(node),type,bases:row.bases.filter(p=>p!==row.path)})
    types.set(row.path,{info,node,instance})
    mapped.add(row.id)
  }
  for (const row of rows.filter(m=>m.kind!=='type')) {
    const owner = row.owner ?? row.id.split(' ')[1]
    const {info,node,instance} = types.get(owner)
    const path = row.explicitPath ?? row.path
    const {kind,id,adapter,deprecated} = row
    const name = row.name ?? 'implement'
    const field = kind==='field' && !row.stat
    const alias = field ? named(instance,name)[0] : lookup(path)
    assert(alias,'Missing declaration for '+id)
    let signature = declaration(alias), target = alias
    if (kind==='instance' || kind==='new' || kind==='static') {
      // The unique receiver-first path identifies the overload even for
      // erased Java types. Match it back to the native TS declaration.
      const options = kind==='instance' ? named(instance,name) : kind==='new' ?
        members(node).filter(ts.isConstructSignatureDeclaration) : named(members(node),name)
      const parameters = alias.parameters.slice(kind==='instance'?1:0)
      const matches = options.filter(m=>m.parameters && shape(m)===shape({parameters}))
      const ref = docs(alias).url
      target = matches.find(m=>ref && docs(m).url===ref) ?? (matches.length===1 ? matches[0]:null)
      assert(target,'No native signature for '+id+' at '+path)
      signature = (kind==='new'?'new '+owner.split('.').at(-1):name)+'('+args(target)+'): '+text(target.type)
    }
    info.items.push({id,kind,name:kind==='new'?'new '+owner.split('.').at(-1):name,signature,
      alias:kind==='new'||kind==='instance'||path!==owner+'.'+name ? 'jts.'+owner+'.'+declaration(alias):undefined,
      path,adapter,deprecated,...docs(target)})
    assert(!mapped.has(id),'Duplicate signature '+id)
    mapped.add(id)
  }
  assert.equal(mapped.size,rows.length)
  for(const {info} of types.values()) info.bases=info.bases.filter(t=>types.has(t))

  const mod = page(pkg.name,'module')
  function helper(group,node,name=node.name?.getText()??'constructor') {
    group.items.push({kind:'helper',name,signature:declaration(node),...docs(node)})
  }
  const generated = new Set([...types.values()].map(t=>t.info.type))
  for(const decl of engine){
    const key = decl.name.text
    if (key==='Engine') {
      for (const m of decl.members) {
        if(m===jts){
          const values = page('jts.values','helpers')
          for(const v of members(lookup('values'))) helper(values,v)
        } else helper(mod,m,'Engine.'+m.name.text)
      }
    } else if (key==='Geometry' || key==='BulkGeometryFactory') {
      const group = pages.get(key==='Geometry'?'geom.Geometry':'geom.GeometryFactory')
      for(const m of members(decl)) if(!group.items.some(i=>i.name===m.name.text))helper(group,m)
    } else if(!generated.has(key))helper(mod,decl)
  }
  for(const [sub,path] of Object.entries(pkg.exports)){
    if(!path.endsWith('.js')||sub==='./worker-runtime')continue
    const group = sub==='.'?mod:page(pkg.name+sub.slice(1),'module')
    for(const decl of exported(root+'/'+path.replace(/\.js$/,'.d.ts'))){
      if(ts.isExportDeclaration(decl))continue
      helper(group,decl)
      if(ts.isInterfaceDeclaration(decl)||ts.isClassDeclaration(decl)){
        for(const m of decl.members)helper(group,m,decl.name.text+'.'+(m.name?.getText()??'constructor'))
      }
    }
  }
  for(const sub of Object.keys(pkg.exports).filter(s=>!pkg.exports[s].endsWith('.js')||s==='./worker-runtime'))
    mod.items.push({kind:'asset',name:sub.slice(2),signature:pkg.name+sub.slice(1)})
  const excluded = api.filter(m=>!m.path)
  assert(excluded.every(m=>m.reason))
  const counts = Object.fromEntries(Object.entries(Object.groupBy(rows,r=>r.kind)).map(([key,list])=>[key,list.length]))
  counts.calls = counts.new+counts.instance+counts.static
  assert.equal(counts.calls,report.signatures??report.coverage.callable.exposed)
  counts.excluded = excluded.length
  const groups = [...pages.values()]
  // Include option declarations referenced by public functions, without implying
  // that the internal worker-options module is a package entry point.
  for(const decl of exported(root+'/worker-options.d.ts')){
    for(const g of groups.filter(g=>g.kind==='module' && g.items.some(i=>i.signature.includes(decl.name.text))))
      helper(g,decl)
  }
  for(const g of groups) {
    g.items.sort((a,b)=>a.name.localeCompare(b.name,'en'))
    const seen = new Set()
    for(const item of g.items){
      item.id ??= g.path+' '+item.name+' '+item.signature
      assert(!seen.has(item.id),'Duplicate '+item.id)
      seen.add(item.id)
    }
  }
  const calls = groups.flatMap(g=>g.items).filter(i=>['instance','static','new'].includes(i.kind))
  assert.equal(calls.length,counts.calls)
  counts.withDocumentation = calls.filter(i=>i.doc).length
  counts.signatureOnly = counts.calls-counts.withDocumentation
  return {version:pkg.version,jts:pkg.jtsVersion,sha256:report.sha256,counts,groups,excluded}
}
