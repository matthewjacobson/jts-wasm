import {presets,preset,operations} from './model.js'
import {preview} from './plot.js'

const $ = id=>document.getElementById(id)
const plot = preview($('plot'))
const tabs = [...document.querySelectorAll('[data-tab]')]
const operation = ()=>operations.find(([,key])=>key===$('operation').value)
let worker, timer, timeout, revision=0, current, tab='wkt'

for (const [id,[title]] of Object.entries(presets)) $('example').add(new Option(title,id))
for (const [name,key] of operations) $('operation').add(new Option(name,key))

function message(text,bad=false){
  $('status').textContent=text
  $('status').classList.toggle('error',bad)
}

function controls(){
  const [,key,arity,param]=operation()
  $('second').hidden=arity!==2
  $('parameter').hidden=!param
  $('param-name').textContent=param||''
  $('slider').min=key==='simplify'?'0':'-10'
  $('slider').value=$('amount').value
  for(const k of ['a','b']) $('format-'+k).textContent=$(k).value.trim().startsWith('{')?'GeoJSON':'WKT'
}

function output(){
  for(const button of tabs) button.setAttribute('aria-pressed',String(button.dataset.tab===tab))
  tabs[0].textContent=current?.scalar?'Value':'WKT'
  tabs[1].textContent=current?.scalar?'JSON':'GeoJSON'
  $('text').textContent=current?.[tab] ?? ''
  $('instructions').hidden=tab!=='code'
  $('copy').disabled=!current
  $('use').disabled=!current || current.scalar
}
tabs.forEach(b=>b.onclick=()=>{tab=b.dataset.tab;output()})

function render(result){
  current=result
  $('metrics').replaceChildren()
  output()
  plot(result)
  if (!result) return
  const names=result.scalar ? ['', 'Result'] : ['', 'Area','Length','Points']
  result.stats.forEach((value,i)=>{
    const item=document.createElement('span')
    const strong=document.createElement('b')
    strong.textContent=typeof value==='number' ? String(Number(value.toPrecision(7))) : value
    item.append(names[i]+' ',strong)
    $('metrics').append(item)
  })
}
function read(){
  const [,op,arity,param]=operation()
  return {op,a:$('a').value,b:arity===2?$('b').value:'',n:param?$('amount').valueAsNumber:1}
}
function stop(){
  clearTimeout(timeout)
  worker?.terminate()
  worker=null
}
function fail(error){
  render(null)
  message(error,true)
  $('text').textContent=error
}
function run(){
  clearTimeout(timer)
  const id=++revision
  if (!worker) {
    worker=new Worker('./engine.js',{type:'module'})
    worker.onerror=()=>{stop();fail('Worker failed to start. Use a browser with WebAssembly GC.')}
    worker.onmessage=({data})=>{
      if(data.id!==revision)return
      clearTimeout(timeout)
      if(data.error) return fail(data.error)
      try {
        render(data.result)
        message(data.result.geometry && !data.result.geometry.coordinates?.length && !data.result.geometry.geometries?.length ?
          'Empty result. Only the inputs are visible.' : 'Updated locally · Ctrl or ⌘ + Enter to run')
      } catch (err) { fail(err.message) }
    }
  }
  message('Running…')
  clearTimeout(timeout)
  timeout=setTimeout(()=>{stop();fail('Worker timed out. Try a simpler shape or run again.')},15000)
  worker.postMessage({id,state:read()})
}
function change(){
  revision++
  clearTimeout(timer)
  controls()
  current=null
  output()
  $('metrics').textContent='Inputs changed'
  if ($('auto').checked) timer=setTimeout(run,180)
  else {stop();message('Press Run to update the preview.')}
}
function load(state){
  render(null)
  $('operation').value=state.op
  $('a').value=state.a
  $('b').value=state.b
  $('amount').value=String(state.n)
  for (const button of document.querySelectorAll('[data-layer]'))button.setAttribute('aria-pressed','true')
  controls()
  run()
}
function reset(){
  history.replaceState(null,'',location.pathname)
  load(preset($('example').value))
}
function fromLink(){
  try {
    const key=location.hash.slice(1)||'parcels'
    if(Object.hasOwn(presets,key)){
      $('example').value=key
      return load(preset(key))
    }
    if(key.length>8000) throw Error()
    const state=JSON.parse(decodeURIComponent(key))
    if(!operations.some(([,op])=>state.op===op) || !Number.isFinite(state.n) ||
      typeof state.a!=='string'||typeof state.b!=='string') throw Error()
    load(state)
  } catch { fail('Invalid link. Choose an example or press Reset.') }
}

async function copy(text,button){
  try {
    await navigator.clipboard.writeText(text)
    const original=button.textContent
    button.textContent='Copied'
    button.disabled=true
    setTimeout(()=>{button.textContent=original;button.disabled=false;output()},1300)
  } catch {
    if(button===$('share')) location.hash=text.split('#')[1]
    message(button===$('share')?'Copy the URL from the address bar.':'Select the result and copy it manually.')
  }
}
$('copy').onclick=()=>current && copy(current[tab],$('copy'))
$('share').onclick=()=>{
  const state=read()
  const fragment=encodeURIComponent(JSON.stringify(state))
  if (!Number.isFinite(state.n)) return message('Enter a valid parameter before sharing.',true)
  if (fragment.length>8000) return message('These inputs are too long for a link. Copy the JavaScript instead.',true)
  copy(location.origin+location.pathname+'#'+fragment,$('share'))
}
$('use').onclick=()=>{$('a').value=current.wkt;change()}
$('swap').onclick=()=>{const a=$('a').value;$('a').value=$('b').value;$('b').value=a;change()}
$('run').onclick=run
$('example').onchange=reset
$('reset').onclick=reset
$('operation').onchange=()=>{
  if(operation()[2]===2 && !$('b').value.trim()) $('b').value=preset('parcels').b
  if(operation()[1]==='simplify' && $('amount').valueAsNumber<0) $('amount').value='1'
  change()
}
for(const k of ['a','b','amount']) $(k).oninput=change
$('slider').oninput=()=>{$('amount').value=$('slider').value;change()}
$('auto').onchange=()=>{if($('auto').checked) run();else clearTimeout(timer)}
addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();run()}})
addEventListener('hashchange',fromLink)
fromLink()
