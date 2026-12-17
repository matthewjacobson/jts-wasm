import {execFileSync} from 'node:child_process'
import {writeFileSync,mkdirSync} from 'node:fs'
import {delimiter} from 'node:path'
import {init} from 'jts-wasm'
import {jar,version} from '../../tools/bindings.mjs'
import {archive} from '../upstream/prepare.mjs'
import {measureGIS} from './gis-run.mjs'

const dir='target/gis'
mkdirSync(dir,{recursive:true})
execFileSync('javac',['-d',dir,'-cp',jar,'bench/roadmap/GisOracle.java'])
const data={}
for(const name of ['usa-lower48','africa','europe','uk','papua']){
  const path='jts-'+version+'/modules/core/src/test/resources/testdata/'+name+'.wkt'
  const src=execFileSync('unzip',['-p',archive,path],{encoding:'utf8',maxBuffer:8*1024*1024})
  const wkts=src.trim().split(/\s+(?=(?:MULTI)?POLYGON\s*\()/i).map(s=>s.replace(/\s+/g,' '))
  const output=execFileSync('java',['-cp',dir+delimiter+jar,'GisOracle'],{
    encoding:'utf8',input:wkts.join('\n')+'\n',maxBuffer:8*1024*1024})
  const refs=output.trimEnd().split(/\r?\n/).map(line=>{
    const [points,area,ids,wkb,probe,hit]=line.split('\t')
    return [Number(points),Number(area),JSON.parse(ids),wkb,probe,JSON.parse(hit)]
  })
  if(refs.length!==wkts.length)throw Error('Truncated reference '+name)
  data[name]={wkts,refs}
}
writeFileSync(dir+'/fixtures.json',JSON.stringify(data))
const results=measureGIS(await init(),data)
writeFileSync(dir+'/node.json',JSON.stringify({node:process.version,version,results},null,2)+'\n')
console.table(Object.entries(results).map(([name,{features,vertices,retained,timing}])=>({
  name,features,vertices,retained,...Object.fromEntries(Object.entries(timing).map(([k,v])=>[k,v.medianMs]))})))
