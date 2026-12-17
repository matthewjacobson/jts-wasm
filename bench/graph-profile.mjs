import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { jar, version } from '../tools/bindings.mjs'
import { denseA, denseB } from './cases.js'

const modified = 'target/native/graph/jts-core-graph.jar'
assert(existsSync(modified),'Run npm run build before profiling the graph')
const report = {version,java:execFileSync('java',['--version'],{encoding:'utf8'}).split('\n')[0]}
for (const [name,path] of Object.entries({upstream:jar,modified})) {
  const output = execFileSync('java',['-Xmx256m','-XX:TLABSize=65536','-XX:-ResizeTLAB',
    '-cp',path,'bench/GraphProfile.java'],{input:denseA+'\n'+denseB+'\n',encoding:'utf8'})
  const [bytes,...sites] = output.trim().split(/\r?\n/)
  assert(Number(bytes)>0 && sites.length,'Missing JVM allocation data')
  const sampleWeights = Object.fromEntries(sites.map(line=>{
    const [method,weight] = line.split('=')
    return [method,Number(weight)]
  }))
  report[name] = {bytesPerOperation:Number(bytes),sampleWeights}
  console.log(name,bytes,'bytes per intersection')
}
writeFileSync('target/graph-profile.json',JSON.stringify(report,null,2)+'\n')
