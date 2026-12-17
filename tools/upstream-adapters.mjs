// Stock builds only. Compile companions alongside the bridge, never into jts-core.
// Package access is checked by javac against the actual release. Hidden objects
// cross the bridge as opaque handles with a Java type test for overload dispatch.
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'

export function adapters({root,bases,methods,java,jar,plan}){
  const opaque=new Set(), packages=new Map(), helpers=[], calls=new Map()
  function companion(pkg,code){
    if(!packages.has(pkg))packages.set(pkg,[])
    packages.get(pkg).push(code)
    return 'org.locationtech.jts.'+pkg+'.WasmAccess.'
  }
  function hide(type){
    if(bases.has(type))throw Error('Review newly visible type '+type)
    bases.set(type,[type,'java.lang.Object'])
    opaque.add(type)
    companion(type.slice(0,type.lastIndexOf('.')),
      'public static boolean is'+type.split('.').at(-1)+'(Object o) { return o instanceof '+java(type)+'; }')
  }
  function check(type){
    return opaque.has(type)?java(type.slice(0,type.lastIndexOf('.')))+'.WasmAccess.is'+type.split('.').at(-1)+'(value)':null
  }
  function helper(name,result,params,expression){
    helpers.push({name,result,params:Object.entries(params),expression})
  }
  function factory(name,result,params,expr){
    const args=Object.entries(params).map(([key,t])=>java(t)+' '+key)
    const pkg=result.slice(0,result.lastIndexOf('.'))
    const target=companion(pkg,'public static '+(opaque.has(result)?'Object':java(result))+' '+name+'('+args.join(', ')+') { return '+
      (expr??'new '+java(result)+'('+Object.keys(params).join(', ')+')')+'; }')
    helper(name,result,params,vals=>target+name+'('+vals.join(', ')+')')
  }
  for(const {name,type,hidden,params,expression} of plan){
    if(hidden)hide(type)
    factory(name,type,params,expression)
  }
  if(methods.some(m=>m.params.includes('java.util.Random'))){
    bases.set('java.util.Random',['java.util.Random','java.lang.Object'])
    helper('random','java.util.Random',{seed:'long'},([seed])=>'new java.util.Random('+seed+')')
  }
  bases.set('java.io.File',['java.io.File','java.lang.Object'])
  helper('writeTextFile','java.io.File',{path:'java.lang.String',text:'java.lang.String'},()=> 'writeTextFile(path, text)')
  helper('deleteFile','boolean',{file:'java.io.File'},([file])=>file+'.delete()')
  for(const m of methods){
    if(m.params.some(t=>opaque.has(t))){
      // Cast only inside the declaring package. A new hidden dependency in
      // another package must fail compilation rather than weaken validation.
      const ctor=m.kind==='new'
      const args=ctor?m.params:[m.owner,...m.params]
      const decl=args.map((t,i)=>(opaque.has(t)?'Object':java(t))+' a'+i)
      const vals=args.map((t,i)=>(opaque.has(t)?'('+java(t)+') ':'')+'a'+i)
      const expr=ctor?'new '+java(m.owner):vals.shift()+'.'+m.name
      const name='call'+calls.size
      const target=companion(m.owner.slice(0,m.owner.lastIndexOf('.')),
        'public static '+java(m.result)+' '+name+'('+decl.join(', ')+') { return '+expr+'('+vals.join(', ')+'); }')
      calls.set(m,target+name)
      m.adapter='package access'
    }else if(helpers.some(h=>m.kind==='instance'&&h.result===m.owner)){
      m.adapter='package factory'
    }else if(m.kind==='new'&&m.owner.endsWith('FileReader')&&['java.io.File','java.lang.String'].includes(m.params[0])){
      m.adapter='TeaVM filesystem'
    }else if(m.owner==='util.StringUtil'&&m.name==='getStackTrace'&&m.params.join() === 'java.lang.Throwable,int'){
      m.adapter='LineNumberReader'
    }
  }
  for(const [pkg,code] of packages){
    const dir=resolve(root,'src/main/java/org/locationtech/jts',pkg.replaceAll('.','/'))
    mkdirSync(dir,{recursive:true})
    writeFileSync(dir+'/WasmAccess.java','package org.locationtech.jts.'+pkg+';\npublic final class WasmAccess {\n    '+code.join('\n    ')+'\n}\n')
  }
  function emit({tree,javaMethods,wrapper,unwrap,wrap,ts}){
    javaMethods.push(`    private static java.io.File writeTextFile(String path, String text) throws java.io.IOException {
        java.io.File file = new java.io.File(path);
        try (java.io.FileOutputStream out = new java.io.FileOutputStream(file)) {
            out.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }
        return file;
    }`)
    for(const {name,result,params,expression} of helpers){
      const sym='value_'+name
      const args=params.map(([key,t])=>wrapper(t)+' '+key)
      const vals=params.map(([key,t])=>unwrap(t,key))
      javaMethods.push('    @JSExport public static '+wrapper(result)+' '+sym+'('+args.join(', ')+') throws Exception { return '+
        wrap(result,expression(vals))+'; }')
      tree.values[name]={sym,declaration:'('+params.map(([key,t])=>key+': '+ts(t)).join(', ')+'): '+ts(result,true)}
    }
  }
  function compile(){
    if(!methods.some(m=>m.adapter==='LineNumberReader'))return
    compileLineReader(root,jar)
  }
  return {opaque,check,helpers,calls,emit,compile}
}

export function compileLineReader(root,jar){
  // TeaVM lacks this JDK class. JTS only calls its Reader constructor and
  // inherited readLine(). Compile for TeaVM input only, never load on a JVM.
  const code=execFileSync('javap',['-cp',jar,'-c','-p','org.locationtech.jts.util.StringUtil'],{encoding:'utf8'})
  const refs=[...code.matchAll(/Method java\/io\/LineNumberReader\.(\S+)/g)].map(m=>m[1])
  if(refs.join()!=='"<init>":(Ljava/io/Reader;)V,readLine:()Ljava/lang/String;')
    throw Error('Review LineNumberReader compatibility for StringUtil: '+refs)
  const file=resolve(root,'LineNumberReader.java')
  writeFileSync(file,'package java.io; public final class LineNumberReader extends BufferedReader { public LineNumberReader(Reader input) { super(input); } }\n')
  execFileSync('javac',['--release','8','-Xlint:-options','-d',resolve(root,'target/classes'),file],{stdio:'inherit'})
}
