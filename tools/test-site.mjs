import {chromium} from 'playwright-core'
import {extname} from 'node:path'
import {readFileSync,readdirSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {startServer} from '../bench/browser-server.mjs'
import assert from 'node:assert/strict'

const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.wasm':'application/wasm',
  '.json':'application/json','.css':'text/css','.txt':'text/plain'}
const assets = new Map()
for (const file of readdirSync('target/site',{recursive:true})) {
  const type = types[extname(file)]
  if (!type) continue
  assert(!file.endsWith('test.html'))
  assets.set('/jts-wasm/'+file.replace(/index\.html$/,''),{type,data:gzipSync(readFileSync('target/site/'+file))})
}
const remote = process.argv.includes('--live')
const {server,url} = remote ? {url:'https://matthewjacobson.github.io'} : await startServer(assets)
const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']})
try {
  const p = await browser.newPage()
  p.setDefaultTimeout(30000)
  const errors = []
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{if(r.status()>=400) errors.push(r.status()+' '+r.url())})
  const home = url+'/jts-wasm/'
  await p.goto(home)
  await p.waitForSelector('#sample pre')
  assert.equal(await p.locator('#npm-install').innerText(),'npm install jts-wasm')
  const version = JSON.parse(readFileSync('package.json')).version
  assert((await p.locator('#version').textContent()).includes(version))
  for(const name of ['survey','range','desk']){
    await p.click('a[href="./'+name+'/"]')
    if(name==='survey') {
      await p.waitForSelector('input:enabled')
      await p.locator('input').fill('5')
      await p.waitForSelector('output[data-width="5"]')
      assert.equal(await p.locator('output').innerText(),'15 m²')
    } else if(name==='range') {
      await p.waitForSelector('#export:enabled')
      assert.equal(await p.locator('#count').textContent(),'16')
    } else {
      await p.waitForSelector('output[data-ready="wasm-analyze"]')
      await p.click('#edit')
      await p.waitForSelector('output[data-ready="wasm-edit"]')
      assert.match(await p.locator('output').textContent(),/^2 shapes/)
      await p.selectOption('select','jsts')
      await p.waitForSelector('output[data-ready="jsts-edit"]')
    }
    console.log('Passed',p.url())
    await p.goto(home)
  }
  assert.deepEqual(errors,[])
} finally {await browser.close();server?.close()}
