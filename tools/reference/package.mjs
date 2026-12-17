// Always consume a hash-checked tarball. Never resolve the checkout's self-reference.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

export const read = f => readFileSync(f,'utf8')
export const json = f => JSON.parse(read(f))
export const save = (f,data) => writeFileSync(f,JSON.stringify(data,null,2)+'\n')
export const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')

export function packages(mode) {
  const base = 'target/jts-build'
  if (mode === '--matrix') {
    return json(base+'/matrix.json').releases.map(r => ({dir:base+'/'+r.version, report:r, key:r.version}))
  }
  if (mode === '--snapshot') {
    const {work,version,commit} = json('target/jts-snapshot/latest.json')
    const dir = work+'/target/jts-build/'+version
    const report = json(dir+'/report.json')
    assert.equal(report.commit,commit)
    return [{dir,report,key:'snapshot'}]
  }
  if (mode === '--candidate') {
    const dir = resolve(process.env.JTS_PROPOSAL_DIR || 'target/jts-proposal','packages')
    const {report,reproduced,pin} = json(dir+'/manifest.json')
    assert(reproduced && report.jar===pin.jar && report.version===pin.version)
    return [{dir,report,key:'candidate'}]
  }
  assert.equal(mode,undefined,'Expected --matrix, --snapshot, --candidate or no arguments')
  const dir = 'target/release'
  const {jts,version,packages} = json(dir+'/manifest.json')
  assert.equal(packages.length,1)
  const [p] = packages
  assert.equal(p.profile,'upstream')
  assert.equal(p.name,'jts-wasm')
  return [{dir,report:{...p,version:jts,packageVersion:version},key:'current'}]
}

export function install({dir,report,key}) {
  const {file,sha256,version,packageVersion,name} = report
  assert.match(key,/^[a-zA-Z0-9][\w.-]*$/)
  assert.equal(name,'jts-wasm')
  assert.match(file,/^jts-wasm-[\w.-]+\.tgz$/)
  const tar = resolve(dir,file)
  assert.equal(sha(tar),sha256,'Package checksum mismatch')
  const out = resolve('target/reference',key)
  mkdirSync(out,{recursive:true})
  const cwd = mkdtempSync(resolve('target','consumer-'))
  save(cwd+'/package.json',{name:'parcel-consumer',private:true,type:'module'})
  execFileSync('npm',['install','--offline','--ignore-scripts','--no-fund','--no-audit','--no-save',
    '--cache',resolve('target/npm-cache'),tar],{cwd})
  const root = cwd+'/node_modules/'+name
  const pkg = json(root+'/package.json')
  assert.equal(pkg.name,name)
  assert.equal(pkg.jtsVersion,version)
  assert.equal(pkg.version,packageVersion)
  assert.equal(sha(tar),sha256)
  return {root,pkg,cwd,out,report}
}
