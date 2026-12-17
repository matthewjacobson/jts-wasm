import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {save,sha} from './package.mjs'
import {chromium,firefox,webkit} from 'playwright-core'

export async function testDocs({out},data) {
  for (const browserType of [chromium,firefox,webkit]) {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage()
      const errors = []
      page.on('pageerror',e=>errors.push(e.message))
      page.on('request',r=>{ if(!r.url().startsWith('file:')) errors.push(r.url()) })
      page.setDefaultTimeout(10000)
      await page.goto(pathToFileURL(out+'/index.html').href)
      assert.equal(await page.locator('#sample pre').textContent(),data.examples['quickstart.ts'])
      assert.equal(await page.locator('nav details a').count(),data.counts.type)
      const search = page.getByRole('searchbox')
      await page.keyboard.press('/')
      assert(await search.evaluate(el=>el===document.activeElement))
      await search.fill('jts.geom.Geometry.buffer')
      await page.keyboard.press('Enter')
      const item = page.locator('article.focused')
      assert.match(await item.textContent(),/buffer\(distance: number\)/)
      assert.match(await item.locator('a[target]').getAttribute('href'),/Geometry\.html#buffer-/)
      await item.locator('summary').click()
      assert.match(await item.locator('details pre').innerText(),/Geometry\.buffer1\(/)
      await page.reload()
      assert.match(await item.textContent(),/distance: number/)
      await search.fill('geom.Geometry.buffer2')
      await page.locator('#results a').first().click()
      await page.locator('article.focused').filter({hasText:'quadrantSegments: number'}).waitFor()
      await search.fill('worker-pool resize')
      await page.locator('#results a').filter({hasText:'GeometryWorkerPool.resize'}).first().click()
      await page.locator('article.focused').filter({hasText:'resize(size:number)'}).waitFor()
      await search.fill('<img src=x onerror=alert(1)>')
      assert.equal(await page.locator('img').count(),0)
      await search.press('Escape')
      await page.setViewportSize({width:375,height:720})
      await page.locator('#menu').click()
      await page.getByText('Examples',{exact:true}).click()
      await page.locator('h1').filter({hasText:'Examples'}).waitFor()
      assert.deepEqual(await page.locator('.example pre').allTextContents(),Object.values(data.examples))
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile overflow')
      await page.locator('#menu').click()
      await page.locator('nav a[href="#excluded"]').click()
      await page.locator('.line').first().waitFor()
      assert.equal(await page.locator('.line').count(),data.counts.excluded)
      assert.deepEqual(errors,[])
    } finally {await browser.close()}
  }
  save(out+'/reference-test.json',{jts:data.jts,sha256:data.sha256,htmlSha256:sha(out+'/index.html'),
    browsers:['chromium','firefox','webkit'],examples:Object.keys(data.examples)})
  console.log(data.jts,'offline reference passed in all three browsers')
}
