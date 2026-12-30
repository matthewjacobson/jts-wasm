import {checkSnippets} from './check.mjs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {cpSync, mkdirSync, writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {read,sha} from '../reference/package.mjs'
import {article} from './story.mjs'

const base = 'https://matthewjacobson.github.io/jts-wasm/'
export function metadata(html,path) {
  const title = html.match(/<title>([^<]+)<\/title>/)[1]
  const summary = html.match(/<meta name="description" content="([^"]+)"/)?.[1] ||
    'Explore JTS geometry operations in JavaScript and TypeScript, with runnable examples and searchable API documentation.'
  const tags = { 'og:title':title, 'og:type':path==='article/'?'article':'website',
    'og:image':base+'preview.png','og:image:width':1280,'og:image:height':640,
    'og:description':summary,'og:url':base+path,'og:image:alt':'jts-wasm · Polygon intersection in JavaScript and TypeScript' }
  return html.replace('</head>',Object.entries(tags).map(([key,value])=>`<meta property="${key}" content="${value}">`).join('\n')+
    `\n<meta name="twitter:card" content="summary_large_image">\n<link rel="canonical" href="${base+path}">\n</head>`)
}

export async function community(site,{cwd,root,pkg}) {
  const dir=site+'/playground'
  mkdirSync(dir)
  for (const f of ['mark.svg','preview.png']) cpSync('docs/assets/'+f,site+'/'+f)
  for (const f of ['app.js','model.js','plot.js','style.css']) cpSync('examples/playground/'+f,dir+'/'+f)
  const template=read('examples/playground/index.html')
  const html=template.replace('{{jts}}',pkg.jtsVersion).replace('{{version}}',pkg.version)
  writeFileSync(dir+'/index.html',metadata(html,'playground/'))
  // Resolve the worker's imports from the verified installation, outside the checkout's package scope.
  cpSync('examples/playground/worker.js',cwd+'/play-worker.js')
  cpSync('examples/playground/model.js',cwd+'/model.js')
  const bundle=await build({absWorkingDir:cwd,entryPoints:['play-worker.js'],outfile:dir+'/engine.js',
    bundle:true,metafile:true,minify:true,format:'esm',target:'es2022',external:['node:*'],loader:{'.wasm':'file'}})
  const wasm=Object.keys(bundle.metafile.outputs).find(name=>name.endsWith('.wasm'))
  assert.equal(sha(resolve(cwd,wasm)),sha(root+'/target/engine/target/wasm/jts.wasm'))
  const {init}=await import(pathToFileURL(root+'/index.js'))
  const engine=await init()
  checkSnippets(engine,await init({overlay:'ng'}),cwd)
  mkdirSync(site+'/article')
  writeFileSync(site+'/article/index.html',metadata(article(engine),'article/'))
  cpSync('tools/community/article.css',site+'/article/style.css')
  const pages=['','article/','playground/','survey/','desk/','range/']
  writeFileSync(site+'/sitemap.xml','<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/">'+
    pages.map(path=>'<url><loc>'+base+path+'</loc></url>').join('')+'</urlset>\n')
}
