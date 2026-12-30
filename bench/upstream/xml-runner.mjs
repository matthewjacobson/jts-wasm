import {fileURLToPath} from 'node:url'
import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'

export function runXml({cp,tests,root,jts,name,timeout=0,overlay='default',trial}){
  const slow = name==='slow', extended = name!=='standard'
  if(overlay!=='default'&&!(slow&&overlay==='ng'))throw Error('Only the slow suite supports --overlay=ng')
  const folder = tests+'/test/resources/testxml'
  const all = readdirSync(folder,{recursive:true}).filter(p=>p.endsWith('.xml')).sort()
  const files = all.filter(p=>
    /^(general|validate)\//.test(p) !== extended && p.endsWith('-slow.xml') === slow).sort()
  const list = root+'/'+name+'.txt'
  writeFileSync(list, files.join('\n'))
  function oracle(action,input) {
    const flags=trial?['-Djts.overlay='+trial,'-Dtrial.timing=true']:overlay==='ng'?['-Djts.overlay=ng']:[]
    return execFileSync('java',[...flags,'-cp',cp,'XmlOracle',action,folder,list],
      {input,timeout:action==='compare'?timeout:0,killSignal:'SIGKILL',encoding:'utf8',maxBuffer:96*1024*1024}).trimEnd().split(/\r?\n/)
  }
  const records=oracle('emit')
  let result,timedOut=false
  if(slow && timeout){
    // Run the exceptional large fixture in a killable process, independent
    // of the JVM deadline. Never classify a timeout as a matching exception.
    try{
      result=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./slow.mjs',import.meta.url)),root,overlay,
        ...trial?[trial]:[]],
        {input:JSON.stringify(records),timeout,killSignal:'SIGKILL',maxBuffer:96*1024*1024}))
    }catch(error){
      if(error.code!=='ETIMEDOUT')throw error
      timedOut=true
      result=executeXml(records,null)
    }
  }else result=executeXml(records,jts,overlay,!!trial)
  const {outputs,entries}=result
  const cases=new Map(entries)
  if(!cases.size)throw Error('Empty XML suite '+name)
  console.log(files.length,'files,',cases.size,'operations')
  let compared
  try{compared=oracle('compare',outputs.join('\n')+'\n')}
  catch(error){
    if(error.code!=='ETIMEDOUT'||!slow||!timeout)throw error
    return {files,all,results:entries.map(([id,test],i)=>({...test,jvm:'timeout',
      wasm:timedOut?'timeout':'unscored',parity:'unscored',payload:timedOut?undefined:outputs[i].slice(id.length+1,200)}))}
  }
  const results=compared.map(line=>{
    const [id,jvm,wasm,parity,detail,ms,areas,points] = line.split('\t')
    if (!cases.has(id)) throw Error('Unexpected JVM result '+id)
    const test = cases.get(id)
    cases.delete(id)
    if(trial)test.jvmMs=Number(ms)
    if(overlay==='ng' && ms)test.jvmOverlay={ms:+ms,areas:JSON.parse(areas),points:JSON.parse(points)}
    return timedOut?{...test,jvm,wasm:'timeout',parity:'unscored'}:{...test,jvm,wasm,parity,...detail && {detail}}
  })
  if (cases.size) throw Error('Missing JVM results')
  return {files,results,all}
}

export function areaDelta([x,y,u,i,ab,ba,s]){
  return Math.max(...[x-i-ab,y-i-ba,ab+ba-s,i+s-u,u-i-ab-ba].map(Math.abs))/(x+y)
}

export function executeXml(records,jts,mode='default',timing=false){
  const methods = !jts?null: new Map(Object.getOwnPropertyNames(jts.geom.Geometry.prototype).map(k=>[k.toLowerCase(),k]))
  const preparedOps = new Set(['intersects','contains','containsProperly','covers'])
  const codes = {intersection:1,union:2,difference:3,symdifference:4}

  // TestCaseGeometryFunctions.overlayAreaTest checks five area identities.
  function areaTest(a,b,test) {
    const start=performance.now()
    const x = a.getArea(), y = b.getArea()
    if (x===0 || y===0) return true
    // Use the installed engine's dispatch for both modes. Only the strict slow check records traces.
    const points=mode==='ng'?[a.getNumPoints(),b.getNumPoints()]:null
    function area(left,right,op){
      const g=left[op](right)
      if(points)points.push(g.getNumPoints())
      return g.getArea()
    }
    const areas=[x,y,area(a,b,'union'),area(a,b,'intersection'),area(a,b,'difference'),area(b,a,'difference'),area(a,b,'symDifference')]
    const passed=areaDelta(areas)<1e-6
    if(points)test.wasmOverlay={ms:performance.now()-start,areas,points}
    return passed
  }
  function invoke(operation,prepared,g,args,test) {
    if (prepared && preparedOps.has(operation)) return g.prepare()[operation](...args)
    const op = operation.toLowerCase()
    const [b,scale] = args
    const overlay = /^(intersection|union|difference|symdifference)(ng|sr)$/.exec(op)
    if (overlay) return jts.operation.overlayng.OverlayNG.overlay(g,b,codes[overlay[1]],
      ...(overlay[2]==='sr' ? [new jts.geom.PrecisionModel(scale)] : []))
    switch (op) {
      case 'buffermitredjoin': {
        const params = new jts.operation.buffer.BufferParameters()
        params.setJoinStyle(2)
        return jts.operation.buffer.BufferOp.bufferOp(g,b,params)
      }
      case 'densify': return jts.densify.Densifier.densify(g,b)
      case 'minclearance': return jts.precision.MinimumClearance.getDistance(g)
      case 'minclearanceline': return jts.precision.MinimumClearance.getLine(g)
      case 'polygonize': {
        const p = new jts.operation.polygonize.Polygonizer(false)
        p.add(jts.geom.util.LinearComponentExtracter.getLines(g))
        return p.getGeometry()
      }
      case 'simplifydp': return jts.simplify.DouglasPeuckerSimplifier.simplify(g,b)
      case 'simplifytp': return jts.simplify.TopologyPreservingSimplifier.simplify(g,b)
      case 'reduceprecision': return jts.precision.GeometryPrecisionReducer.reduce(g,new jts.geom.PrecisionModel(b))
      case 'unionarea': return g.union().getArea()
      case 'unionlength': return g.union().getLength()
      case 'overlayareatest': return areaTest(g,b,test)
      default: if(!methods.has(op))throw Error('Unsupported XML operation '+operation)
        return g[methods.get(op)](...args)
    }
  }

  function parse(scale,a,b) {
    const factory = scale ? new jts.geom.GeometryFactory(new jts.geom.PrecisionModel(+scale)) : new jts.geom.GeometryFactory()
    function read(base64) {
      if (!base64) return null
      const text = Buffer.from(base64,'base64').toString()
      return /^[\da-f]{6}/i.test(text)
        ? new jts.io.WKBReader(factory).read(Buffer.from(text.replaceAll(/\s/g,''),'hex'))
        : new jts.io.WKTReader(factory).read(text)
    }
    return {A:read(a),B:read(b)}
  }
  function encode(result) {
    if (typeof result === 'boolean') return 'B'+result
    if (typeof result === 'number') return 'D'+result
    return 'G'+Buffer.from(result.toWKB()).toString('base64')
  }

  const cases = new Map()
  const outputs = []
  let inputs, prepared, error
  for (const line of records) {
    const [tag,...fields] = line.split('\t')
    if (tag==='case') {
      const [scale,prep,a,b] = fields
      prepared = prep==='true'
      error = null
      if(jts)try { inputs = parse(scale,a,b) } catch (e) { error = e }
      continue
    }
    if (tag!=='op') throw Error('Unexpected oracle record '+line.slice(0,160))
    const [id,sourceLine,expected,op,receiver,...args] = fields
    if (cases.has(id)) throw Error('Duplicate test '+id)
    const test = {id,line:+sourceLine,op,expected:expected==='true',prepared:prepared && preparedOps.has(op)}
    cases.set(id,test)
    if(!jts){outputs.push(id+'\tEtimeout');continue}
    try {
      if (error) throw error
      const values = args.map(s=>/^[ab]$/i.test(s) ? inputs[s.toUpperCase()] :
        op.toLowerCase()==='relate' ? s : Number(s))
      let actual
      const start=timing&&performance.now()
      try {actual=invoke(op,prepared,inputs[receiver.toUpperCase()],values,test)}
      finally {if(timing)test.wasmMs=performance.now()-start}
      outputs.push(id+'\t'+encode(actual))
    } catch (e) {
      if(e.message?.startsWith('Unsupported XML operation'))throw e
      outputs.push(id+'\tE'+String(e.message ?? e).replaceAll(/\s+/g,' '))
    }
  }
  return {outputs,entries:[...cases]}
}
