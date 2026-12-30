import {compilePlatform,install,setupPlatform,gmlChecks} from './platform.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync,readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {compileLineReader} from '../../tools/upstream-adapters.mjs'
import {xmlBlockers} from './snapshot-diagnostics.mjs'
import {release} from '../../tools/upstream-release.mjs'
import {mapReleasedPlatform} from '../../tools/teavm-platform.mjs'
import {discover,driver,execute} from './core-runner.mjs'

// Java tests need direct class access. Recreate the package bridge, check
// its public bindings against the installation, then add a test-only entry.
export async function prepareCore(options){
  const {root,jar,version,classes,deps,installed,offline}=options
  const cases=discover({...options,extended:true})
  for(const t of cases)if(['XML parser','Java2D','Locale.forLanguageTag','external resource'].includes(t.skip)){
    t.platform=t.skip
    t.adapter=t.platform!=='Java2D'
    t.skip=''
  }
  let gml=gmlChecks(cases)
  let blockers=[]
  console.log(cases.length,'JUnit tests,',cases.filter(t=>t.skip).length,'Wasm exclusions')
  const stage=root+'/probe',output=stage+'/target',input=stage+'/src/main/java'
  execFileSync(process.execPath,['tools/auto.mjs','--native','--upstream='+version,'--generate-only'],{
    stdio:'inherit',env:{...process.env,JTS_BUILD_DIR:stage,
      JTS_SOURCES_JAR:resolve('target/jts-cache/jts-core-'+version+'-sources.jar')}
  })
  for(const file of ['index.js','index.d.ts']){
    assert(readFileSync(stage+'/'+file).equals(readFileSync(installed+'/'+file)),'Package binding drift in '+file)
  }
  const path=input+'/poc/Bridge.java'
  const source=readFileSync(path,'utf8')
  assert(source.trimEnd().endsWith('}'))
  const selector=options.trial?`
    @org.teavm.jso.JSExport public static void selectOverlay(boolean ng) {
      org.locationtech.jts.geom.OverlayTrial.select(ng);
    }
  `:''
  const generate=()=>writeFileSync(path,source.slice(0,source.lastIndexOf('}'))+selector+install+gml.java+driver(cases)+'}\n')
  generate()
  const build=output+'/classes'
  cpSync(classes,build,{recursive:true})
  for(const dep of deps)execFileSync('jar',['xf',dep,'junit/','org/'],{cwd:build})
  if(JSON.parse(readFileSync(stage+'/inventory.json')).some(m=>m.adapter==='LineNumberReader'))compileLineReader(stage,jar)
  compilePlatform(build,root)
  if(!release(version).development)mapReleasedPlatform(build)
  const original=new Set(execFileSync('jar',['tf',jar],{encoding:'utf8'}).split(/\r?\n/))
  for(const name of readdirSync(build,{recursive:true}).filter(p=>p.endsWith('.class')))
    assert(!original.has(name),'Tests shadow JTS class '+name)
  const compile=stdio=>execFileSync('mvn',[...(offline?['-o']:[]),'-q','-B','-ntp','process-classes',
    '-Dpoc.source='+input,'-Dpoc.output='+output,'-Dpoc.graphJar='+jar],{stdio,encoding:'utf8',maxBuffer:16*1024*1024})
  if(options.snapshot&&release(version).development)
    execFileSync(process.execPath,['tools/snapshot-dev.mjs',version,stage],{stdio:'inherit'})
  else if(!options.snapshot)compile('inherit')
  else try{compile('pipe')}catch(error){
    // Only a diagnostic snapshot can retry. Preserve the compiler errors
    // and every affected test ID. A second failure always propagates.
    const log=(error.stdout??'')+(error.stderr??'')
    writeFileSync(root+'/compiler.log',log)
    blockers=xmlBlockers(log)
    if(!blockers.length){console.error(log.slice(-4000));throw error}
    const blocked=cases.filter(t=>t.platform==='XML parser')
    if(!blocked.length)throw error
    for(const t of blocked){
      t.skip='XML test platform unavailable'
      delete t.platform
      delete t.adapter
    }
    console.warn('Snapshot XML platform failed, retrying without',blocked.length,'tests',blockers)
    gml={java:'',run:()=>blocked.filter(t=>t.id.includes('.io.gml2.Static')&&t.id.endsWith('RoundTrip'))
      .map(({id})=>({id,op:'GMLWriter',wasm:'blocked',error:'XML test platform unavailable'}))}
    generate()
    compile('inherit')
  }
  return {cases,output,gml,blockers}
}

export async function runCore(options){
  const {root}=options
  const {cases,output,gml,blockers}=await prepareCore(options)
  let module
  const rows=await execute(cases,output,probe=>{
    module=probe
    return setupPlatform(probe,root,options.core)
  })
  return {rows,blockers,writers:gml.run(module,options.jts)}
}
