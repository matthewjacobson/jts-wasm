// Reproduce the historical target/native layout for source-level controls.
// Derive their inputs from the experimental build, independent of npm defaults.
import {readFileSync} from 'node:fs'
const manifest=JSON.parse(readFileSync('target/native/package.json'))
export const files=['index.js','index.d.ts',...manifest.files.map(f=>'target/native/'+f)]
export function asset(path){
  if(path==='package.json')return Buffer.from(JSON.stringify({...manifest,files}))
  if(path==='index.js'||path==='index.d.ts')return Buffer.from("export * from './target/native/index.js'\n")
  return readFileSync(path)
}
