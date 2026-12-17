// Additional members of the unmodified upstream distribution. All conversion
// happens in the generated bridge. No classes are added to the JTS namespace.
export function surfaceBindings({fields,callbacks,tree,owners,ts,java,wrapper,wrap,unwrap,arrayHelpers,javaMethods}){
  const members=new Map(),runtime=[]
  function declare(owner,stat,line){
    if(!members.has(owner))members.set(owner,{instance:[],static:[]})
    members.get(owner)[stat?'static':'instance'].push(line)
  }
  function check(owner,name){
    const obj=owner.split('.').reduce((o,k)=>o[k],tree)
    if(Object.hasOwn(obj,name))throw Error('Binding name collision '+owner+'.'+name)
  }
  for(const [i,f] of fields.entries()){
    if(f.reason)continue
    const {owner,name,result,stat,readonly}=f
    check(owner,name)
    const recv=stat?'':wrapper(owner)+' self'
    const expr=(stat?java(owner):unwrap(owner,'self'))+'.'+name
    const path='api.jts.'+owner+(stat?'':'.prototype')
    const symbol='field'+i
    arrayHelpers(result)
    javaMethods.push('    @JSExport public static '+wrapper(result)+' '+symbol+'('+recv+') { return '+wrap(result,expr)+'; }')
    const self=stat?'':'unwrap(this)'
    let props='get(){return wrap(surface.'+symbol+'('+self+'))}'
    if(!readonly){
      const params=recv+(stat?'':', ')+wrapper(result)+' v'
      javaMethods.push('    @JSExport public static void '+symbol+'Set('+params+') { '+expr+' = '+unwrap(result,'v')+'; }')
      props+=',set(v){surface.'+symbol+'Set('+(stat?'':self+',')+'unwrap(v))}'
    }
    runtime.push('Object.defineProperty('+path+','+JSON.stringify(name)+',{enumerable:true,'+props+'})')
    declare(owner,stat,(readonly?'readonly ':'')+name+': '+ts(result,true))
    f.path=owner+(stat?'.':'.prototype.')+name
  }
  for(const [i,[owner,methods]] of Object.entries(callbacks).entries()){
    if(methods[0].reason)continue
    check(owner,'implement')
    const params=[],body=[],args=[],types=[]
    for(const [j,m] of methods.entries()){
      const id='Callback'+i+'_'+j
      const {name,result}=m
      for(const t of [...m.params,result])arrayHelpers(t)
      const signature=fn=>m.params.map((t,k)=>fn(t,k)).join(', ')
      const decl=fn=>signature((t,k)=>fn(t)+' a'+k)
      const stream=name==='read'&&m.params[0]==='byte[]'&&result==='int'
      const buffer='org.teavm.jso.typedarrays.Int8Array'
      javaMethods.push('    @org.teavm.jso.JSFunctor public interface '+id+' extends org.teavm.jso.JSObject { '+
        wrapper(result)+' invoke('+(stream?buffer+' a0':decl(wrapper))+'); }')
      params.push(id+' f'+j)
      const call='f'+j+'.invoke('+signature((t,k)=>wrap(t,'a'+k))+')'
      body.push('        @Override public '+java(result)+' '+name+'('+decl(java)+') { '+
        (stream?'var bytes = '+buffer+'.copyFromJavaArray(a0); int n = f'+j+'.invoke(bytes); for(int k=0;k<n;k++)a0[k]=bytes.get(k); return n':
          result==='void'?call:'return '+unwrap(result,call))+'; }')
      types.push(name+'('+signature((t,k)=>'arg'+k+': '+ts(t,true))+'): '+ts(result))
      args.push('callback(impl,'+JSON.stringify(name)+')')
    }
    javaMethods.push('    @JSExport public static '+wrapper(owner)+' implement'+i+'('+params.join(', ')+') {\n'+
      '      return '+wrap(owner,'new '+java(owner)+'(){\n'+body.join('\n')+'\n      }')+';\n    }')
    declare(owner,true,'implement(impl: { '+types.join(', ')+' }): '+ts(owner))
    runtime.push('api.jts.'+owner+'.implement=impl=>wrap(surface.implement'+i+'('+args.join(', ')+'))')
  }
  const install=`
  function callback(impl,key) {
    if (typeof impl?.[key] !== 'function') throw TypeError('Missing callback '+key)
    return (...args) => unwrap(impl[key](...args.map(wrap)))
  }
  `+runtime.join('\n  ')+'\n'
  return {members,install}
}
