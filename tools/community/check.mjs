import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {calculate,preset,presets,operations} from '../../examples/playground/model.js'

// Only run snippets generated from the repository fixtures. Never evaluate visitor input.
export function checkSnippets(engine,cwd){
  const examples = [...Object.keys(presets).map(preset),
    ...operations.map(([,op])=>({...preset('parcels'),op}))]
  const expected=[]
  const source=examples.map((state,i)=>{
    const {wkt,code}=calculate(engine,state)
    expected.push(wkt)
    writeFileSync(cwd+'/snippet-'+i+'.mjs',code)
    return "await import('./snippet-"+i+".mjs')"
  })
  writeFileSync(cwd+'/snippets.mjs',source.join('\n'))
  const output=execFileSync(process.execPath,['snippets.mjs'],{cwd,encoding:'utf8'})
  assert.deepEqual(output.trim().split(/\r?\n/),expected)
  console.log('Verified',expected.length,'playground examples against the installed package')
}

export async function checkPages(p,home,shots){
  const narrow=async name=>{
    if(shots) await p.screenshot({path:'target/'+name+'.png'})
    await p.setViewportSize({width:375,height:830})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflows on mobile')
    if(shots) await p.screenshot({path:'target/'+name+'-mobile.png',fullPage:true})
    await p.setViewportSize({width:1280,height:800})
  }
  const result=async text=>p.waitForFunction(text=>document.querySelector('#text').textContent.startsWith(text) &&
    document.querySelector('#metrics b'),text)
  await p.click('a[href="./article/"]')
  await p.waitForSelector('#snippet')
  assert.equal(await p.locator('.bar').count(),6)
  assert.doesNotMatch(await p.locator('article').innerText(),/\{\{|NaN|undefined/)
  const snippet=await p.locator('#snippet').textContent()
  await narrow('article')
  await p.click('a[href="../playground/#sliver"]')
  await result('POLYGON EMPTY')
  await p.click('[data-tab=code]')
  assert.equal(await p.locator('#text').textContent(),snippet)
  await p.click('[data-tab=wkt]')
  await p.fill('#amount','-1')
  await result('POLYGON (')
  await p.goto(home)
  await p.click('a[href="./playground/"]')
  await result('POLYGON (')
  assert.equal(await p.locator('#plot g path').count(),3)
  await narrow('playground')
  await p.selectOption('#example','courtyard')
  await result('false')
  await p.fill('#b','{"type":"Feature","geometry":{"type":"Point","coordinates":[1,1]}}')
  await result('true')
  await p.fill('#b','{')
  await p.waitForSelector('#status.error')
  assert(await p.isDisabled('#copy'))
  await p.selectOption('#example','repair')
  await result('MULTIPOLYGON')
  await p.click('[data-tab=json]')
  assert.equal(JSON.parse(await p.locator('#text').textContent()).type,'MultiPolygon')
  await p.click('[data-tab=wkt]')
  await p.click('#use')
  await p.selectOption('#operation','isValid')
  await result('true')
  await p.uncheck('#auto')
  await p.fill('#a','POINT (2 1)')
  await p.selectOption('#operation','distance')
  await p.fill('#b','POINT (5 5)')
  await p.click('#run')
  await result('5')
  await p.goto(home+'playground/#'+encodeURIComponent(JSON.stringify({...preset('parcels'),op:'distance',a:'POINT (0 0)',b:'POINT (6 8)'})))
  await result('10')
  console.log('Passed article and interactive playground',p.url().split('#')[0])
  await p.goto(home)
}
