import assert from 'node:assert/strict'
import {writeFileSync,rmSync,existsSync} from 'node:fs'
import {catalog} from './catalog.mjs'
import {packages,install,read,save,sha,json} from './package.mjs'

const here = name => read(new URL(name,import.meta.url))
export function generate(context) {
  const {out,root} = context
  const data = catalog(context)
  data.notices = Object.fromEntries(['LICENSE','NOTICE','target/engine/JTS-NOTICES.txt','target/engine/TEAVM-NOTICES.txt']
    .map(file=>[file,read(root+'/'+file)]))
  data.examples = {'quickstart.ts':here('quickstart.ts'),'parcels.ts':read('examples/vite/src/parcels.ts'),
    'worker.ts':read('examples/vite/src/worker.ts'),'vite.config.js':read('examples/vite/vite.config.js')}
  // Do not interpret upstream Javadoc as HTML or replacement patterns.
  const mark = read('docs/assets/mark.svg').replace('<svg ','<svg width="34" height="34" aria-hidden="true" ')
  const template = here('index.html').replace('<!-- brand-mark -->',mark)
  const parts = {APP:here('app.js'),STYLE:here('style.css'),DATA:JSON.stringify(data).replaceAll('<','\\u003c')}
  const html = template.replace(/\/\*(APP|STYLE|DATA)\*\//g,(_,part)=>parts[part])
  const file = out+'/index.html'
  writeFileSync(file,html)
  const {version,jts,sha256,counts} = data
  const htmlSha256 = sha(file)
  for(const result of ['integration.json','reference-test.json']){
    const path = out+'/'+result
    if(existsSync(path) && (json(path).sha256!==sha256 || json(path).htmlSha256!==htmlSha256))rmSync(path)
  }
  save(out+'/coverage.json',{version,jts,sha256,counts,htmlSha256})
  console.log(jts,'→',file,counts.calls,'callable signatures')
  return data
}

const [task,mode,...extra] = process.argv.slice(2)
assert(['docs','test'].includes(task)&&!extra.length)
for(const item of packages(mode)){
  const context = install(item)
  try {
    const data = generate(context)
    if(task==='test'){
      for(const name of ['integration.json','reference-test.json']) rmSync(context.out+'/'+name,{force:true})
      const {testDocs}=await import('./test-docs.mjs')
      const {integration}=await import('./integration.mjs')
      await testDocs(context,data)
      await integration(context)
    }
  } finally {rmSync(context.cwd,{recursive:true,force:true})}
}
