// Diagnostic for TeaVM upgrades. Compile the same Java subclass once with
// the stock class library and once with only the ArrayList transformer.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const version=readFileSync('pom.xml','utf8').match(/<teavm.version>([^<]+)/)[1]
const core=resolve(homedir(),'.m2/repository/org/teavm/teavm-core',version,'teavm-core-'+version+'.jar')
mkdirSync('target',{recursive:true})
const root=mkdtempSync(resolve('target/clone-control-'))
const results={teavm:version}
for(const mode of ['stock','plugin']){
  const output=root+'/'+mode
  if(mode==='plugin'){
    const classes=output+'/classes'
    mkdirSync(classes+'/META-INF/services',{recursive:true})
    execFileSync('javac',['-cp',core,'-d',classes,'tools/ArrayListClonePlugin.java'])
    writeFileSync(classes+'/META-INF/services/org.teavm.vm.spi.TeaVMPlugin','ArrayListClonePlugin\n')
  }
  execFileSync('mvn',['-B','-ntp',...process.argv.includes('--offline')?['-o']:[],'process-classes',
    '-Dpoc.source='+resolve('bench/upstream/clone'),'-Dpoc.output='+output],{stdio:'inherit'})
  if(mode==='stock'){
    results.jvm=execFileSync('java',['-cp',output+'/classes','poc.Bridge'],{encoding:'utf8'}).trim()
  }
  const {load}=await import(pathToFileURL(output+'/wasm/runtime.mjs'))
  const {exports}=await load(readFileSync(output+'/wasm/jts.wasm'))
  try{results[mode]=exports.check()}catch(e){results[mode]=String(e)}
  console.log(mode,results[mode])
  if(mode==='stock'&&results.stock==='pass'){
    console.log('Stock TeaVM passed. Review whether the clone transformer can be retired.')
    break
  }
}
writeFileSync('target/clone-control.json',JSON.stringify(results,null,2)+'\n')
assert.equal(results.jvm,'pass')
assert.equal(results.plugin??results.stock,results.jvm)
