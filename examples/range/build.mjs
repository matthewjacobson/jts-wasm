// Build the consumer from an installed archive. The app never imports a
// generated checkout entry or fetches a Wasm, map or script at runtime.
import {execFileSync} from 'node:child_process'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,existsSync,mkdirSync,copyFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {archive} from '../../bench/upstream/prepare.mjs'
import {version} from '../../tools/bindings.mjs'

const out=resolve('target/range-app'),cwd=out+'/consumer'
const src='examples/range/'
mkdirSync(cwd,{recursive:true})
const read=p=>readFileSync(p,'utf8')
const sha=b=>createHash('sha256').update(b).digest('hex')
const manifest=JSON.parse(read('target/release/manifest.json'))
const pkg=manifest.packages.find(p=>p.profile==='upstream')
if(!pkg || manifest.jts!==version)throw Error('Run npm run release:check for the current JTS version')
const tar=resolve('target/release',pkg.file)
if(sha(readFileSync(tar))!==pkg.sha256)throw Error('Upstream archive checksum mismatch')
writeFileSync(cwd+'/package.json',JSON.stringify({private:true,type:'module'}))
const dir=cwd+'/node_modules/'+pkg.name
if(!existsSync(cwd+'/installed')||read(cwd+'/installed')!==pkg.sha256||!existsSync(dir+'/index.js')){
  execFileSync('npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund','--no-save',
    '--cache',resolve('target/npm-cache'),tar],{cwd})
  writeFileSync(cwd+'/installed',pkg.sha256)
}
const raw=execFileSync('unzip',['-p',archive,'jts-'+version+'/modules/core/src/test/resources/testdata/usa-lower48.wkt'])
if(sha(raw)!=='9595de6cbba8962525ddc87d2ae245059f03c209defc1a8c6cceda6417a7d0b6')
  throw Error('Review feature ordering against states.json before using changed data')
const wkts=raw.toString().trim().split(/\s+(?=(?:MULTI)?POLYGON\s*\()/i)
const states=JSON.parse(read(src+'states.json'))
if(states.length!==wkts.length)throw Error('State catalog does not match JTS data')
writeFileSync(cwd+'/states.json',JSON.stringify(states.map(([code,name],i)=>({code,name,wkt:wkts[i]}))))
for(const f of ['adapters.js','spatial.js','kernel.js','worker.js','app.js','map.js'])copyFileSync(src+f,cwd+'/'+f)
writeFileSync(cwd+'/engine.js',"export {init} from '"+pkg.name+"'\n")
writeFileSync(cwd+'/binary.js',"export {default as wasm} from '"+pkg.name+"/jts.wasm'\n")
const bundle=async entry=>(await build({absWorkingDir:cwd,entryPoints:[entry],platform:'browser',
  ...(entry==='worker.js'?{format:'iife',define:{'import.meta.url':'self.location.href'}}:{format:'esm'}),
  bundle:true,write:false,minify:true,external:['node:*'],loader:{'.wasm':'binary','.txt':'text'}})).outputFiles[0].text
const boundary='Boundaries adapted from JTS Core test data, usa-lower48.wkt. State names assigned locally.'
const jtsNotices=read(dir+'/target/engine/JTS-NOTICES.txt')
const compare=process.argv.includes('--compare')
const builds={}
async function make(name,label,release,bootstrap,notices){
  writeFileSync(cwd+'/bootstrap.js',"import {"+name+" as adapt} from './adapters.js'\n"+bootstrap)
  writeFileSync(cwd+'/worker.txt',await bundle('worker.js'))
  writeFileSync(cwd+'/notices.txt',[label+' '+release,boundary,jtsNotices,read(dir+'/LICENSE'),read(dir+'/NOTICE'),read(dir+'/target/engine/TEAVM-NOTICES.txt'),...notices].join('\n\n'))
  const script=await bundle('app.js')
  const html=read(src+'index.html').replace('JTS Wasm</button>',label+'</button>')
    .replace('/* styles */',()=>read(src+'style.css'))
    .replace('/* code */',()=>script.replaceAll(/<\/script/gi,'<\\/script'))
  const file=name==='standard'?'Range.html':'Range-'+label+'.html'
  writeFileSync(out+'/'+file,html)
  builds[name]={file,release,bytes:Buffer.byteLength(html),gzip:gzipSync(html).length,sha256:sha(html)}
  console.log('Built',file,builds[name].bytes,'bytes')
}
await make('standard','JTS Wasm',manifest.version,`
  import {init} from './engine.js'
  import {wasm} from './binary.js'
  export const engine=WebAssembly.compile(wasm,{builtins:['js-string']}).then(init).then(adapt)
`,[pkg.name+' · JTS Core '+version,read(dir+'/target/engine/TEAVM-NOTICES.txt')])
writeFileSync(out+'/build.json',JSON.stringify({pkg,jts:version,...builds.standard},null,2))
if(compare){
  await make('jsts','JSTS',JSON.parse(read('node_modules/jsts/package.json')).version,`
    import 'jsts/dist/jsts.min.js'
    export const engine=Promise.resolve(adapt(globalThis.jsts))
  `,[read('node_modules/jsts/dist/jsts.min.js').split('*/')[0]+'*/'])
  // The Graal loader normally fetches a sibling Wasm file. Embed the exact
  // binary in the worker and expose its startup promise for offline use.
  const base='node_modules/@wcohen/wasmts/'
  const loader=read(base+'dist/wasmts.js')
  const fetchCode='const wasmPath = config.wasm_path || runtime.getCurrentFile() + ".wasm";\n    const file = await runtime.fetchData(wasmPath);'
  const run='GraalVM.run(load_cmd_args(),config).catch(e => { console.error(e); throw e; });'
  if(!loader.includes(fetchCode)||!loader.includes(run))throw Error('Review changed WasmTS loader')
  writeFileSync(cwd+'/graal.js',"import binary from '@wcohen/wasmts/dist/wasmts.js.wasm'\nexport let ready\n"+
    loader.replace(fetchCode,'const file = binary;').replace(run,'ready=GraalVM.run(load_cmd_args(),config);'))
  const notices=['THIRD_PARTY_NOTICES.md','LICENSE_EDLv1.txt','LICENSE_EPLv2.txt','LICENSE_Apache-2.0.txt',
    'LICENSE_GraalVM-CE.txt','LICENSE_UPL-1.0.txt'].map(file=>read(base+file))
  await make('wasmts','WasmTS',JSON.parse(read(base+'package.json')).version,`
    import {ready} from './graal.js'
    export const engine=ready.then(()=>adapt(globalThis.wasmts))
  `,[loader.match(/\/\*\n \* Copyright[^]*?\*\//)[0],...notices])
  writeFileSync(out+'/sizes.json',JSON.stringify(builds,null,2)+'\n')
}
