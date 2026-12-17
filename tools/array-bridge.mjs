// TeaVM copies JS arrays into Java. Pass a generated JS callback for each
// output buffer, including object arrays which require fresh handle wrappers.
export function arrayBridge(){
  const bridges=[],matrices=[]
  function method({m,args,sym,call,params,java,wrapper,wrap,unwrap}){
    const buffers=[]
    const read=m.name==='read'&&m.params[0]==='byte[]'&&m.result==='int'
    if(m.result!=='void'&&!read)return
    let body=''
    for(const [k,t] of args.entries()){
      if(!t.endsWith('[]'))continue
      const type='Sink'+sym+'_'+k
      buffers.push(k)
      body+='    @org.teavm.jso.JSFunctor public interface '+type+' extends org.teavm.jso.JSObject { void accept('+wrapper(t)+' array); }\n'
      params+=', '+type+' out'+k
    }
    if(!buffers.length)return
    bridges.push([sym,buffers])
    body+='    @JSExport public static '+wrapper(m.result)+' '+sym+'('+params+') throws Exception {\n'
    for(const k of buffers){
      const arg=unwrap(args[k],'p'+k)
      body+='        '+java(args[k])+' a'+k+' = '+arg+';\n'
      call=call.replace(arg,'a'+k)
    }
    body+='        '+(read?'int count = ':'')+call+';\n'
    for(const k of buffers)body+='        out'+k+'.accept('+wrap(args[k],'a'+k)+');\n'
    return body+(read?'        return count;\n':'')+'    }'
  }
  function install(){
    return `
  const copies = new WeakMap()
  const exports = Object.create(rawExports)
  for(const [name,index] of `+JSON.stringify(matrices)+`){
    Object.defineProperty(exports,name,{value:(...args)=>{
      const rows=args[index],matrix=rawExports.value_matrix(rows.length)
      rows.forEach((row,i)=>rawExports.setRow(matrix,i,row))
      args[index]=matrix
      return rawExports[name](...args)
    }})
  }
  for(const [name,indices] of `+JSON.stringify(bridges)+`){
    Object.defineProperty(exports,name,{value:(...args)=>rawExports[name](...args,...indices.map(i=>array=>{
      const dest=args[i]
      if(ArrayBuffer.isView(dest))dest.set(array)
      else copies.get(dest)(array)
    }))})
  }
`
  }
  return {method,install,matrix:(sym,index)=>matrices.push([sym,index])}
}
