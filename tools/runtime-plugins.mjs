import {execFileSync} from 'node:child_process'
import {homedir} from 'node:os'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'

export function compilePlugins(build,tests=false){
  const version=readFileSync('pom.xml','utf8').match(/<teavm.version>([^<]+)/)[1]
  const pin=JSON.parse(readFileSync('tools/teavm-lock.json'))
  if(version!==pin.version) throw Error('Review collection ordering, ArrayList cloning and decimal parsing against TeaVM '+version)
  const teavm=resolve(homedir(),'.m2/repository/org/teavm/teavm-core',version,'teavm-core-'+version+'.jar')
  // The plugin must compile before the first Maven process-classes run.
  if(!existsSync(teavm))execFileSync('mvn',['-B','-ntp','dependency:get',
    '-Dartifact=org.teavm:teavm-core:'+version,'-Dtransitive=false'],{stdio:'inherit'})
  if(createHash('sha256').update(readFileSync(teavm)).digest('hex')!==pin.core)throw Error('Unexpected TeaVM compiler checksum')
  const plugins=['tools/CollectionOrderPlugin','tools/ArrayListClonePlugin','tools/DecimalPlugin']
  if(tests)plugins.push('bench/upstream/TestPlatformPlugin')
  mkdirSync(build+'/META-INF/services',{recursive:true})
  execFileSync('javac',['-cp',teavm,'-d',build,...plugins.map(p=>p+'.java')],{stdio:'inherit'})
  writeFileSync(build+'/META-INF/services/org.teavm.vm.spi.TeaVMPlugin',plugins.map(p=>p.split('/').pop()+'\n').join(''))
}
