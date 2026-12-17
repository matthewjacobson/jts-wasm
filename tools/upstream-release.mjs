import {readFileSync} from 'node:fs'
const pinned=JSON.parse(readFileSync('tools/jts-lock.json'))
const historical=JSON.parse(readFileSync('tools/jts-releases.json'))
export const releases=[...historical,pinned]
if(new Set(releases.map(r=>r.version)).size!==releases.length)throw Error('Duplicate JTS release pin')
export function release(version){
  const entry=releases.find(r=>r.version===version)
  const snapshot=/^\d+\.\d+\.\d+-SNAPSHOT$/.test(version)&&/^[a-f0-9]{40}$/.test(entry?.commit)&&entry.commit===entry.tag
  if(!entry||(!snapshot&&!/^\d+\.\d+\.\d+$/.test(version)))throw Error('Unknown JTS release '+version+'. Add its verified hashes to tools/jts-releases.json.')
  return entry
}

// JTSVersion.toString() separates the qualifier with a space, unlike Maven.
export const runtimeVersion=version=>version.replace(/-SNAPSHOT$/,' SNAPSHOT')
