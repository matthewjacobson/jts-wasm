import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {calculate,preset,presets,operations,isOverlay,difference} from '../../examples/playground/model.js'

// Only run snippets generated from the repository fixtures. Never evaluate visitor input.
export function checkSnippets(engine,ng,cwd){
  const examples = [...Object.keys(presets).map(preset),
    ...operations.map(([,op])=>({...preset('parcels'),op})),
    ...operations.filter(([,op])=>isOverlay(op)).map(([,op])=>({...preset('parcels'),op,mode:'compare'})),
    {...preset('rings'),mode:'ng'}]
  const expected=[]
  const cases=[]
  const source=[]
  for (const state of examples){
    const results=(state.mode==='compare'?['default','ng']:[state.mode]).map(mode=>
      calculate(mode==='ng'?ng:engine,state,mode))
    const [a,b]=results
    if(state.a===preset('notch').a){
      assert(Math.abs(a.stats[1]-b.stats[1])<2e-8)
      assert(a.stats[2]-b.stats[2]>200 && a.normalized!==b.normalized)
    }
    if(state.a===preset('rings').a && b)assert(a.json!==b.json && a.normalized===b.normalized)
    if(state.a===preset('spike').a)assert(a.error && b.stats[1]===20)
    cases.push({state,summary:b?difference(a,b):'',outputs:results.map(({wkt,code,json,error},index)=>{
      if(error){
        assert(state.a===preset('spike').a && index===0,error)
        return {error}
      }
      const file='snippet-'+source.length+'.mjs'
      expected.push(wkt)
      writeFileSync(cwd+'/'+file,code)
      source.push("await import('./"+file+"')")
      return {code,result:JSON.parse(json)}
    })})
  }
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
  for(const {state,outputs,summary} of cases){
    await p.goto(home+'playground/#'+encodeURIComponent(JSON.stringify(state)))
    // Wait for this particular input, even when consecutive examples use the same operation.
    await p.click('[data-tab=code]')
    for(const [i,{code,error}] of outputs.entries()){
      const suffix=i?'-ng':''
      await p.waitForFunction(([id,expected])=>document.getElementById(id).textContent===expected,['text'+suffix,code||error])
      assert.equal(await p.isDisabled('#copy'+suffix),!!error)
    }
    assert.equal(await p.locator('#summary').textContent(),summary)
    await p.click('[data-tab=json]')
    for(const [i,{result,error}] of outputs.entries()){
      if(!error)compare(JSON.parse(await p.locator(i?'#text-ng':'#text').textContent()),result,state.op)
    }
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
  await p.click('#examples a[href="#notch"]')
  await p.waitForFunction(()=>document.querySelector('#summary').textContent.includes('Length -200.21'))
  await narrow('compare')
  await p.click('#examples a[href="#rings"]')
  await p.waitForFunction(()=>document.querySelector('#summary').textContent.includes('Order differs'))
  const starts=()=>p.locator('.first').evaluateAll(nodes=>nodes.map(n=>Number(n.getAttribute('cx'))))
  const [left,right]=await starts()
  assert(left<right)
  await p.click('#plus')
  const [zoomLeft,zoomRight]=await starts()
  assert(zoomLeft<left && zoomRight>right)
  await p.click('[data-layer="2"]')
  assert.equal((await starts()).length,0)
  await p.click('[data-layer="2"]')
  // Capture writes in this test tab only. Never access the system clipboard.
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,
    value:{writeText:async text=>{window.copied=text}}}))
  await p.click('#copy-ng')
  assert.equal(await p.evaluate(()=>window.copied),await p.locator('#text-ng').textContent())
  await p.fill('#a','{"type":"Point","coordinates":[3,3]}')
  await p.waitForFunction(()=>document.querySelector('#summary').textContent==='Identical XY output')
  assert.equal(await p.locator('#explanation').textContent(),'')
  await p.click('#share')
  const link=await p.evaluate(()=>window.copied)
  assert.equal(JSON.parse(decodeURIComponent(new URL(link).hash.slice(1))).mode,'compare')
  await p.fill('#b','{')
  await p.waitForFunction(()=>document.querySelector('#summary').textContent==='Both runs failed')
  assert(await p.isDisabled('#copy-ng'))
  await p.goto(link)
  await p.waitForFunction(()=>document.querySelector('#text-ng').textContent==='POINT (3 3)')
  assert.equal(await p.locator('#text').textContent(),'POINT (3 3)')
  await p.click('#examples a[href="#spike"]')
  await p.waitForFunction(()=>document.querySelector('#summary').textContent==='JTS default failed')
  assert(await p.isDisabled('#use'))
  assert(await p.isEnabled('#copy-ng'))
  const next=await p.locator('#text-ng').textContent()
  await p.click('#use-ng')
  assert.equal(await p.inputValue('#a'),next)
  await p.click('[data-mode=ng]')
  await p.click('[data-tab=code]')
  await p.waitForFunction(()=>document.querySelector('#text').textContent.includes("overlay: 'ng'"))
  assert(await p.isHidden('#plot-ng'))
  await p.click('[data-tab=wkt]')
  await p.selectOption('#example','courtyard')
  await result('false')
  assert(await p.isHidden('#algorithm'))
  assert(await p.isHidden('#text-ng'))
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
