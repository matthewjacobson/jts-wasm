// This job only handles a verified tarball. Never install it or run package scripts.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'

export function candidate(dir,tag) {
  const {version,packages,jts}=JSON.parse(readFileSync(resolve(dir,'manifest.json')))
  assert.match(version,/^\d+\.\d+\.\d+$/)
  assert.equal(tag,'v'+version)
  assert.equal(packages.length,1)
  const [pkg]=packages
  assert.equal(pkg.profile,'upstream')
  assert.equal(pkg.name,'jts-wasm')
  assert.equal(pkg.private,false)
  assert.equal(pkg.file,'jts-wasm-'+version+'.tgz')
  const file=resolve(dir,pkg.file)
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),pkg.sha256)
  const contents=JSON.parse(execFileSync('tar',['-xOf',file,'package/package.json'],{encoding:'utf8'}))
  assert.equal(contents.name,pkg.name)
  assert.equal(contents.version,version)
  assert.equal(contents.jtsVersion,jts)
  assert.equal(contents.private,false)
  assert.equal(contents.license,'Apache-2.0')
  assert.equal(contents.repository.url,'git+https://github.com/matthewjacobson/jts-wasm.git')
  return file
}

if(import.meta.main){
  const [mode,dir]=process.argv.slice(2)
  assert(['--dry-run','--stage'].includes(mode))
  const dry=mode==='--dry-run'
  if(!dry){
    assert.equal(process.env.GITHUB_ACTIONS,'true')
    assert.equal(process.env.GITHUB_REPOSITORY,'matthewjacobson/jts-wasm')
    assert.equal(process.env.GITHUB_EVENT_NAME,'push')
    assert.equal(process.env.GITHUB_REF_TYPE,'tag')
    assert(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)
  }
  const tag=dry?'v'+JSON.parse(readFileSync('package.json')).version:process.env.GITHUB_REF_NAME
  const file=candidate(dir,tag)
  execFileSync('npm',['stage','publish',file,'--access=public','--ignore-scripts',
    '--registry=https://registry.npmjs.org/',...dry?['--dry-run','--offline']:[]],{stdio:'inherit'})
}
