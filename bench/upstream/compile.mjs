import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { delimiter, resolve } from 'node:path'
const central = 'https://repo.maven.apache.org/maven2/'
export function verify(path, checksum) {
  const bytes = readFileSync(path)
  if (createHash('sha256').update(bytes).digest('hex') !== checksum) throw Error('Unexpected SHA-256 for ' + path)
}
export function fetchFile(name, url, checksum, offline=false) {
  const path = resolve('target', name)
  if (!existsSync(path)) {
    if(offline)throw Error('Missing offline test dependency '+path)
    const bytes = execFileSync('curl', ['-fsSL','--proto','=https', '--max-time', '120', url], {maxBuffer:64*1024*1024})
    writeFileSync(path, bytes)
  }
  verify(path, checksum)
  return path
}

export function compileSuite(suite,{root,zip,modules,jar,offline=false}){
  const core = resolve(root, modules, 'core/src/test')
  const tests = resolve(root, modules, 'tests/src')
  const dependency=(name,url,hash)=>fetchFile(name,url,hash,offline)
  const dir = suite === 'xml' ? 'tests/src/' : 'core/src/test/'
  execFileSync('jar', ['xf',zip, modules+dir], {cwd:root})
  const deps = suite === 'xml' ? [
    dependency('jdom2.jar',central+'org/jdom/jdom2/2.0.6.1/jdom2-2.0.6.1.jar',
      '0b20f45e3a0fd8f0d12cdc5316b06776e902b1365db00118876f9175c60f302c'),
    dependency('commons-lang3.jar',central+'org/apache/commons/commons-lang3/3.18.0/commons-lang3-3.18.0.jar',
      '4eeeae8d20c078abb64b015ec158add383ac581571cddc45c68f0c9ae0230720')
  ] : [
    dependency('junit.jar',central+'junit/junit/4.13.2/junit-4.13.2.jar',
      '8e495b634469d64fb8acfa3495a065cbacc8a0fff55ce1e31007be4c16dc57d3'),
    dependency('hamcrest-core.jar',central+'org/hamcrest/hamcrest-core/1.3/hamcrest-core-1.3.jar',
      '66fdef91e9739348df7a096aa384a5685f4e875584cce89386a7a47251c4d8e9')
  ]
  const src = suite === 'xml' ? tests+'/main/java' : core+'/java'
  const classes = root+'/'+suite+'-classes'
  rmSync(classes,{recursive:true,force:true})
  const files = readdirSync(src,{recursive:true}).filter(p=>p.endsWith('.java')).sort()
  const cp = [jar,...deps,classes].join(delimiter)
  execFileSync('javac',['-nowarn','--release','17','-encoding','UTF-8','-cp',cp,'-d',classes,
    ...(suite==='xml' ? ['bench/upstream/XmlOracle.java','bench/upstream/BufferResultMatcher.java']
      : ['bench/upstream/CoreSuite.java']), ...files.map(p=>src+'/'+p)])
  return {cp,classes,deps,files,core,tests}
}

