// TeaVM's newer substitution rules require T-prefixed platform shims.
// Use the same mapping for development builds and released Maven compilers.
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {delimiter,resolve} from 'node:path'

export function mapFixtures(classes,adapters,cp){
  const src=resolve('bench/upstream/twkb')
  const run=(cmd,...args)=>execFileSync(cmd,args,{stdio:'inherit'})
  const tools=adapters+'-mapping-tools'
  run('javac','-proc:none','-cp',cp,'-d',tools,src+'/MapFixtures.java')
  run('java','-cp',cp+delimiter+tools,'MapFixtures',classes,adapters)
  if(existsSync(classes+'/javax/xml')){
    run('javac','-proc:none','-cp',cp,'-d',adapters,src+'/FixturePolicy.java')
    const services=adapters+'/META-INF/services/'
    mkdirSync(services,{recursive:true})
    writeFileSync(services+'org.teavm.extension.spi.substitution.SubstitutionPolicy','FixturePolicy\n')
  }
}

export function mapReleasedPlatform(classes){
  const {version}=JSON.parse(readFileSync('tools/teavm-lock.json'))
  if(version.localeCompare('0.18.0','en',{numeric:true})<0)return
  const cp=['extension-spi','relocated-libs-asm','relocated-libs-asm-commons'].map(name=>{
    const artifact='teavm-'+name
    return resolve(homedir(),'.m2/repository/org/teavm',artifact,version,artifact+'-'+version+'.jar')
  })
  if(!cp.every(existsSync))execFileSync('mvn',['-B','-ntp','dependency:get',
    '-Dartifact=org.teavm:teavm-core:'+version],{stdio:'inherit'})
  mapFixtures(classes,classes,cp.join(delimiter))
}
