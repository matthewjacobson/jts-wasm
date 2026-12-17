import { execFileSync } from 'node:child_process'
import { discover,driver,execute } from './core-runner.mjs'
import { resolve } from 'node:path'
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { counts, report } from './report.mjs'
import { core, dependencies, root } from './prepare.mjs'

const {cp,classes,deps,files} = dependencies('core')
const cases = discover({root,cp,core,files})
const input = root+'/generated'
const output = root+'/core-wasm'
mkdirSync(input+'/poc',{recursive:true})
cpSync('tools/DecimalParser.java',input+'/poc/DecimalParser.java')
writeFileSync(input+'/poc/Bridge.java',`package poc;
public class Bridge {
  ${readFileSync('tools/decimal.java.inc','utf8')}
  public static void main(String[] args) {}
${driver(cases)}
}`)
// The probe has its own output and classpath. No test classes enter the package.
const probeClasses = root+'/probe-classes'
rmSync(probeClasses,{recursive:true,force:true})
cpSync(classes,probeClasses,{recursive:true})
for (const dep of deps) execFileSync('jar',['xf',dep,'junit/','org/'],{cwd:probeClasses})
const graph = resolve('target/native/graph/jts-core-graph.jar')
execFileSync('jar',['xf',graph],{cwd:probeClasses})
execFileSync('jar',['cf',root+'/probe.jar','-C',probeClasses,'.'])
execFileSync('mvn',['-q','-B','-ntp','process-classes','-Dpoc.source='+input,'-Dpoc.output='+output,
  '-Dpoc.graphJar='+root+'/probe.jar'],{stdio:'inherit'})
const results=await execute(cases,output)
const skipped = results.filter(t=>t.skip)
const failures = results.filter(t=>t.jvm!=='pass' || (!t.skip && t.wasm!=='pass'))
report('core',results,{
  classes:new Set(results.map(t=>t.id.split('#')[0])).size,
  jvmPassed:results.filter(t=>t.jvm==='pass').length,
  wasmPassed:results.filter(t=>t.wasm==='pass').length,
  exclusions:counts(skipped,t=>t.skip), skipped
},failures)
assert.equal(results.length,2138,'Changed Core inventory')
assert.equal(skipped.length,52,'Changed Core exclusions')
