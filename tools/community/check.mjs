import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {calculate,preset,presets,operations} from '../../examples/playground/model.js'

// Only run snippets generated from the repository fixtures. Never evaluate visitor input.
export function checkSnippets(engine,cwd){
  const examples = [...Object.keys(presets).map(preset),
    ...operations.map(([,op])=>({...preset('parcels'),op}))]
  const expected=[]
  const cases=[]
  const source=examples.map((state,i)=>{
    const {wkt,code,json}=calculate(engine,state)
    expected.push(wkt)
    cases.push({state,code,result:JSON.parse(json)})
    writeFileSync(cwd+'/snippet-'+i+'.mjs',code)
    return "await import('./snippet-"+i+".mjs')"
  })
  writeFileSync(cwd+'/snippets.mjs',source.join('\n'))
  const output=execFileSync(process.execPath,['snippets.mjs'],{cwd,encoding:'utf8'})
  assert.deepEqual(output.trim().split(/\r?\n/),expected)
  writeFileSync('target/playground-cases.json',JSON.stringify(cases))
  console.log('Verified',expected.length,'playground examples against the installed package')
}

// Runtime math can differ in the last bit of a rounded buffer arc. Preserve
// geometry types, ring structure, point order and scalar predicates exactly.
function compare(actual,expected,path){
  if(typeof expected==='number'){
    assert(Number.isFinite(actual) && Math.abs(actual-expected)<=1e-12,
      path+' expected '+expected+', got '+actual)
  } else if(expected && typeof expected==='object'){
    assert.equal(Array.isArray(actual),Array.isArray(expected),path)
    assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort(),path)
    for(const key of Object.keys(expected))compare(actual[key],expected[key],path+'.'+key)
  } else assert.equal(actual,expected,path)
}

async function checkExamples(p,home) {
  const cases=JSON.parse(readFileSync('target/playground-cases.json','utf8'))
  for(const {state,code,result} of cases){
    await p.goto(home+'playground/#'+encodeURIComponent(JSON.stringify(state)))
    // Wait for this particular input, even when consecutive examples use the same operation.
    await p.click('[data-tab=code]')
    await p.waitForFunction(code=>document.querySelector('#text').textContent===code,code)
    await p.click('[data-tab=json]')
    compare(JSON.parse(await p.locator('#text').textContent()),result,state.op)
  }
  console.log('Matched',cases.length,'browser examples against Node')
}

export async function checkPages(p,home,shots){
  const narrow=async name=>{
    await p.waitForLoadState('load')
    if(shots) await p.screenshot({path:'target/'+name+'.png'})
    await p.setViewportSize({width:375,height:830})
    await p.waitForFunction(()=>innerWidth===375 && document.documentElement.scrollWidth<=innerWidth,
      undefined,{timeout:5000})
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
  await checkExamples(p,home)
  await p.goto(home)
}
