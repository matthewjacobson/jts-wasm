import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { delimiter, resolve } from 'node:path'
import { cpSync, mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {pathToFileURL} from 'node:url'

export function discover({root,cp,core,files,extended=false,trial}){
  const names = files.filter(p=>(p.startsWith('org/locationtech/jts/') &&
    (p.endsWith('Test.java') || (extended && p.endsWith('TestOne.java')))) ||
    (extended && p.startsWith('test/jts/fail/') && p.endsWith('.java')))
    .map(p=>p.slice(0,-5).replaceAll('/','.'))
  writeFileSync(root+'/classes.txt',names.join('\n'))
  // JTS TestFiles uses a URL path literally, including %20 in checkout paths.
  const resources = mkdtempSync(resolve(tmpdir(),'jts-test-'))
  try {
    cpSync(core+'/resources/testdata',resources+'/testdata',{recursive:true})
    // The union test silently returns when its old data/ path is missing.
    mkdirSync(resources+'/data')
    cpSync(resources+'/testdata/africa.wkt',resources+'/data/africa.wkt')
    execFileSync('java',[...trial?['-Djts.overlay='+trial]:[],'-cp',resources+delimiter+cp,'CoreSuite',root+'/classes.txt',root+'/core.tsv',
      ...trial?['org.locationtech.jts.geom.OverlayTrial']:[]],
      {maxBuffer:16*1024*1024})
  } finally { rmSync(resources,{recursive:true}) }
  const cases = readFileSync(root+'/core.tsv','utf8').trimEnd().split(/\r?\n/).map(row=>{
    const [id,jvm,skip,hooks,param='',ns] = row.split('\t')
    return {id,jvm,skip,hooks,param,...trial&&{jvmMs:Number(ns)/1e6}}
  })
  if(!extended)console.log(cases.length,'JUnit tests,',cases.filter(t=>t.skip).length,'Wasm exclusions')

  return cases
}
export function driver(cases){
  const groups = Object.groupBy(cases.filter(t=>!t.skip), t=>t.id.split('#')[0])
  const methods = []
  const routes = []
  for (const [type,tests] of Object.entries(groups)) {
    const fn = 'group'+methods.length
    routes.push('case '+methods.length+': '+fn+'(index); break;')
    const calls = tests.map((t,i)=>{
      t.group = methods.length
      t.index = i
      const name = t.id.split('#')[1]
      const instance = 'new '+type+'('+t.param+')'
      // Reach protected JUnit 3 hooks through a generated subclass if needed.
      const call = t.hooks==='true'
        ? instance+' { void invoke() throws Throwable { setUp(); try { '+name+'(); } finally { tearDown(); } } }.invoke()'
        : instance+'.'+name+'()'
      return 'case '+i+': '+call+'; break;'
    })
    methods.push('static void '+fn+'(int i) throws Throwable { switch (i) { '+calls.join('\n')+' default: throw new AssertionError(); } }')
  }
  return `
  @org.teavm.jso.JSExport public static String run(int group, int index) {
    try {
      switch(group) { ${routes.join('\n')} default: throw new AssertionError(); }
      return "pass";
    } catch(Throwable e) { return e.toString(); }
  }
  ${methods.join('\n')}
`
}
export async function execute(cases,output,setup,trial){
  const {load} = await import(pathToFileURL(output+'/wasm/runtime.mjs'))
  const {exports:probe} = await load(readFileSync(output+'/wasm/jts.wasm'))
  const guard=setup?.(probe)
  for (const t of cases) if (!t.skip) {
    const before=t.adapter?guard():null
    if(trial)probe.selectOverlay(trial==='ng')
    const start=trial&&performance.now()
    try { t.wasm = probe.run(t.group,t.index) }
    catch (e) { t.wasm = String(e) }
    if(trial)t.wasmMs=performance.now()-start
    if(t.adapter && t.wasm==='pass' && before===guard())throw Error('Unused platform adapter: '+t.id)
  }
  const results = cases.map(({id,jvm,wasm,skip,platform,jvmMs,wasmMs})=>({id,jvm,...platform && {platform},...skip ? {skip} : {wasm},
    ...trial&&{jvmMs,wasmMs}}))
  return results
}
