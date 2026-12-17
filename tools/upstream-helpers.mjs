// The Java inventory cannot see JS-only entry points. Read the installed
// declarations independently of the generator and match real own properties.
import assert from 'node:assert/strict'
import ts from 'typescript'

export function helperCatalog(source,api,runtime){
  const file=ts.createSourceFile('index.d.ts',source,ts.ScriptTarget.Latest)
  const declarations=new Map()
  const generated=new Set(api.filter(m=>m.path&&m.kind==='instance').map(m=>m.owner+'.'+m.name))
  function add(scope,node){
    const key=scope+'.'+node.name.text
    assert(!declarations.has(key),'Duplicate or shadowed helper '+key)
    declarations.set(key,node.getText(file).replace(/\s+/g,' '))
  }
  for(const decl of file.statements){
    if(ts.isFunctionDeclaration(decl))add('module',decl)
    if(!ts.isInterfaceDeclaration(decl))continue
    const scope=decl.name.text
    if(!['Engine','Geometry','BulkGeometryFactory','SpatialIndex'].includes(scope))continue
    for(const m of decl.members){
      if(scope==='Engine'&&m.name.text==='jts'){
        const values=m.type.members.find(t=>t.name.text==='values')
        for(const item of values.type.members)add('values',item)
      }else if(scope!=='Geometry'||!generated.has('geom.Geometry.'+m.name.text))add(scope,m)
    }
  }
  const paths=[]
  for(const [scope,names] of Object.entries(runtime)){
    const owner=scope==='Geometry'?'geom.Geometry':scope==='BulkGeometryFactory'?'geom.GeometryFactory':null
    for(const name of names)if(!owner||!generated.has(owner+'.'+name))paths.push(scope+'.'+name)
  }
  assert.deepEqual(paths.sort(),[...declarations.keys()].sort(),'Installed helper declarations and exports disagree')
  return Object.fromEntries(paths.map(k=>[k,declarations.get(k)]))
}

// Additions pass automatically. Compare both across pins and against the last
// reviewed snapshot so a generator regression affecting every pin is visible.
export function reviewHelpers(results,reviewed){
  const snapshots=new Map()
  const expected={}
  for(const {version,added} of reviewed?.releases??[]){
    for(const path of added)expected[path]=reviewed.signatures[path]
    snapshots.set(version,{...expected})
  }
  const issues=[],signatures={},releases=[]
  for(const {helpers,access,report:{version,sha256},api} of results){
    for(const [path,previous] of Object.entries({...snapshots.get(version),...signatures})){
      if(helpers[path]!==previous)issues.push({version,path,previous,current:helpers[path]??null})
    }
    const added=Object.keys(helpers).filter(path=>!Object.hasOwn(signatures,path))
    Object.assign(signatures,helpers)
    const calls=api.filter(m=>m.path&&['instance','static','new'].includes(m.kind))
    const adapted=calls.filter(m=>m.adapter)
    const contracts=access.map(({name,type,hidden,dependency})=>{
      const users=adapted.filter(m=>hidden?m.id.split('(')[1].slice(0,-1).split(',').includes(type):m.owner===type)
      assert(helpers['values.'+name]&&users.length,'Unaccounted package access '+name)
      return {name,type,hidden,dependency,users:users.map(m=>m.id)}
    })
    releases.push({version,sha256,helperCount:Object.keys(helpers).length,added,contracts,
      direct:calls.length-adapted.length,adapted:adapted.length,
      platform:adapted.filter(m=>!m.adapter.startsWith('package ')).map(m=>m.id)})
  }
  return {signatures,releases,issues}
}
