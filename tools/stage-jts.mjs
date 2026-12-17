import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'

export function withVersion(pom,version){
  assert.match(version,/^\d+\.\d+\.\d+$/)
  const pattern=/(<artifactId>jts-core<\/artifactId>\s*<version>)[^<]+/
  assert.match(pom,pattern)
  return pom.replace(pattern,(_,prefix)=>prefix+version)
}

// Operate on the disposable discovery checkout or the isolated rehearsal.
export function releaseChanges(root,lock,next){
  const read=file=>JSON.parse(readFileSync(root+'/'+file))
  const json=data=>JSON.stringify(data,null,2)+'\n'
  assert.deepEqual(read('tools/jts-lock.json'),lock)
  const pom=readFileSync(root+'/pom.xml','utf8')
  assert.equal(withVersion(pom,lock.version),pom)
  assert(next.version.localeCompare(lock.version,'en',{numeric:true})>0)
  const history=read('tools/jts-releases.json')
  assert(!history.some(r=>[lock.version,next.version].includes(r.version)))
  return {'tools/jts-releases.json':json([...history,lock]),'pom.xml':withVersion(pom,next.version),'tools/jts-lock.json':json(next)}
}

export function stageRelease(root,lock,next){
  for(const [file,data] of Object.entries(releaseChanges(root,lock,next)))writeFileSync(root+'/'+file,data)
}
