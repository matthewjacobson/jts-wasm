// Build only the public examples from verified installed packages.
import {cpSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {install, packages, read, json, sha} from './reference/package.mjs'
import {community,metadata} from './community/pages.mjs'

const site = resolve('target/site')
const ctx = install(packages()[0])
try {
  const {root, cwd, out, report} = ctx
  const coverage = json(out+'/coverage.json')
  assert.equal(coverage.sha256, report.sha256)
  assert.equal(coverage.htmlSha256, sha(out+'/index.html'))
  rmSync(site,{recursive:true,force:true})
  mkdirSync(site+'/range',{recursive:true})
  cpSync('target/range-app/Range.html',site+'/range/index.html')
  const project = 'https://github.com/matthewjacobson/jts-wasm'
  const links = `<div class="tiles"><a href="./playground/"><b>Geometry playground</b><span>Run WKT or GeoJSON and copy the JavaScript.</span></a>
    <a href="./article/"><b>How we ported JTS</b><span>Follow a disappearing parcel from Turf to the JVM.</span></a></div>
    <h2>Try the examples</h2>
    <div class="tags"><a href="./survey/">Parcel survey ↗</a><a href="./range/">Range map ↗</a>
    <a href="./desk/">Parcel desk ↗</a><a href="${project}#try-it-from-source">Install from source ↗</a>
    <a href="${project}/blob/main/docs/COMPATIBILITY.md">Compatibility ↗</a>
    <a href="${project}/blob/main/examples/migration/README.md">Migrate from JSTS ↗</a></div>`
  const install = `<p>Install the <a href="https://www.npmjs.com/package/jts-wasm">public beta from npm</a>.
    See the <a href="${project}/blob/main/CHANGELOG.md">release notes</a> for version details.</p>
    <pre id="npm-install">npm install jts-wasm</pre>`
  const html = read(out+'/index.html').replace('<!-- hosted-links -->',links)
    .replace('<!-- hosted-install -->',install)
  assert(html.includes(links) && html.includes(install))
  writeFileSync(site+'/index.html',metadata(html.replace('</head>','<link rel="icon" href="./mark.svg"></head>'),''))
  await community(site,ctx)
  const notices = ['LICENSE','NOTICE','target/engine/JTS-NOTICES.txt','target/engine/TEAVM-NOTICES.txt']
    .map(f=>read(root+'/'+f)).join('\n\n')
  const fixture = resolve('examples/vite')
  for (const file of ['src','index.html','vite.config.js']) cpSync(fixture+'/'+file,cwd+'/'+file,{recursive:true})
  symlinkSync(fixture+'/node_modules/vite',cwd+'/node_modules/vite','dir')
  for (const [name,dir] of [['survey',cwd],['desk',resolve('examples/migration')]]) {
    const {build} = await import(new URL('../examples/'+(name==='survey'?'vite':'migration')+'/node_modules/vite/dist/node/index.js',import.meta.url))
    const dest = site+'/'+name
    await build({root:dir,base:'/jts-wasm/'+name+'/',logLevel:'error',publicDir:false,
      configFile:false,worker:{format:'es'},
      build:{target:'es2022',outDir:dest,license:{fileName:'dependencies.txt'}}})
    const binaries = readdirSync(dest+'/assets').filter(f=>f.endsWith('.wasm'))
    assert.equal(binaries.length,1)
    assert.equal(sha(dest+'/assets/'+binaries[0]),sha(root+'/target/engine/target/wasm/jts.wasm'))
    let extra = ''
    if (name==='desk') {
      const {parcels,analyze,cleanup,edit} = json(dir+'/public/cases.json')
      // Publish only the map data. Omit regional stress and repair fixtures.
      writeFileSync(dest+'/cases.json',JSON.stringify({parcels,analyze:[analyze[0]],cleanup:[cleanup[0]],edit:[edit[0]]}))
      extra = 'JSTS 2.12.1, Björn Harrtell and contributors, EDL 1.0 (included above).\nhttps://github.com/bjornharrtell/jsts\n'+
        'Cadastre Etalab, 1 January 2025, projected from https://cadastre.data.gouv.fr/datasets/cadastre-etalab\n'+
        'Licence Ouverte 2.0 https://www.data.gouv.fr/pages/legal/licences/etalab-2-0\n'
    }
    writeFileSync(dest+'/notices.txt',[notices,extra,read(dest+'/dependencies.txt')].join('\n\n'))
    const index = dest+'/index.html'
    const credits = '<small style="display:block;margin-top:12px"><a href="../">API reference</a> · <a href="./notices.txt">Notices</a></small>'
    const end = name==='desk' ? '</aside>' : '</main>'
    writeFileSync(index,read(index).replace(end,credits+end))
  }
} finally { rmSync(ctx.cwd,{force:true,recursive:true}) }
