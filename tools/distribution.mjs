// Share the checkout's explicit npm allowlist. The generated Java, classes,
// test harness and other engines must never enter the package.
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {guide} from './package-guide.mjs'
import {releases} from './upstream-release.mjs'

export const base=JSON.parse(readFileSync('package.json'))
export const current=releases.at(-1).version
export const engineDir='target/engine'

export function copyAsset(source,destination){
  mkdirSync(dirname(destination),{recursive:true})
  copyFileSync(source,destination)
}

export function distribution(dir,engine,jts,count,{experimental=false}={}){
  const {name,version,files,engines,types,exports,type,sideEffects}=base
  const pkg={name:experimental?name+'-experimental':name,
    version:jts===current?version:version+'-jts.'+jts,jtsVersion:jts,
    private:true,license:base.license,repository:base.repository,homepage:base.homepage,
    bugs:base.bugs,keywords:base.keywords,type,sideEffects,engines,types,exports:{...exports},files:[...files]}
  const {commit,development}=releases.find(pin=>pin.version===jts)??{}
  if(commit){
    pkg.jtsCommit=commit
    pkg.version+='.git'+commit.slice(0,12)
  }
  if(experimental){
    delete pkg.exports['./api.json']
    pkg.files=pkg.files.filter(f=>!f.endsWith('/api.json'))
  }
  for(const file of pkg.files){
    if(file.endsWith('/TEAVM-NOTICES.txt'))continue
    const from=file.startsWith(engineDir+'/') ? engine+file.slice(engineDir.length) :
      experimental&&file.startsWith('worker-options.') ? 'experimental/'+file : file
    copyAsset(from,dir+'/'+file)
  }
  const teavm=commit&&development ? development.version+' git '+development.commit :
    readFileSync('pom.xml','utf8').match(/<teavm.version>([^<]+)/)[1]
  writeFileSync(dir+'/'+engineDir+'/TEAVM-NOTICES.txt','TeaVM '+teavm+' https://teavm.org/\n\n'+readFileSync('tools/LICENSE_Apache-2.0.txt','utf8'))
  const {description,readme,example}=guide(pkg,experimental?'experimental':'upstream',jts,count)
  pkg.description=description
  writeFileSync(dir+'/package.json',JSON.stringify(pkg,null,2)+'\n')
  writeFileSync(dir+'/README.md',readme)
  return {pkg,example}
}
