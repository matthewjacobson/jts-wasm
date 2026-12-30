import {presets,preset,operations,comparisons,isOverlay,difference} from './model.js'
import {preview} from './plot.js'

const $ = id=>document.getElementById(id)
const plot = preview($('plot'),$('plot-ng'))
const tabs = [...document.querySelectorAll('[data-tab]')]
const modes = [...document.querySelectorAll('[data-mode]')]
const operation = ()=>operations.find(([,key])=>key===$('operation').value)
const workers = new Map()
let timer, revision=0, current=[], tab='wkt', mode='default'

for (const [id,[title]] of Object.entries(presets)) $('example').add(new Option(title,id))
for (const [name,key] of operations) $('operation').add(new Option(name,key))
for (const key of Object.keys(comparisons)){
  const link=document.createElement('a')
  link.href='#'+key
  link.textContent=presets[key][0]
  link.onclick=()=>{if(location.hash===link.hash)fromLink()}
  $('examples').append(link)
}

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
  $('algorithm').hidden=!isOverlay(key)
  if(!isOverlay(key))mode='default'
  for(const button of modes)button.setAttribute('aria-pressed',String(button.dataset.mode===mode))
  $('plot').setAttribute('aria-label',mode==='ng'?'OverlayNG geometry preview':'JTS default geometry preview')
  document.querySelector('.work').classList.toggle('compare',mode==='compare')
  const match=Object.keys(comparisons).find(id=>{
    const {op,a,b}=preset(id)
    return mode==='compare' && key===op && $('a').value===a && $('b').value===b
  })
  $('explanation').textContent=comparisons[match]||''
  for (const link of $('examples').children) link.setAttribute('aria-current',String(link.hash==='#'+match))
}

const suffixes=['','-ng']
function output(){
  for(const button of tabs) button.setAttribute('aria-pressed',String(button.dataset.tab===tab))
  tabs[0].textContent=current[0]?.scalar?'Value':'WKT'
  tabs[1].textContent=current[0]?.scalar?'JSON':'GeoJSON'
  $('instructions').hidden=tab!=='code'
  suffixes.forEach((suffix,i)=>{
    const r=current[i]
    $('text'+suffix).textContent=r?.error || r?.[tab] || ''
    const label=mode==='compare'?(i?'OverlayNG':'JTS default'):''
    $('copy'+suffix).setAttribute('aria-label',label?'Copy '+label+' result':'Copy')
    $('use'+suffix).setAttribute('aria-label',label?'Use '+label+' result as A':'Use as A')
    $('copy'+suffix).disabled=!r || !!r.error
    $('use'+suffix).disabled=!r || !!r.error || r.scalar
  })
}
tabs.forEach(b=>b.onclick=()=>{tab=b.dataset.tab;output()})

function metrics(container,result){
  container.replaceChildren()
  container.classList.toggle('error',!!result?.error)
  if (!result || result.error) {
    container.textContent=result?.error || 'Running…'
    return
  }
  const names=result.scalar ? ['', 'Result'] : ['', 'Area','Length','Points']
  result.stats.forEach((value,i)=>{
    const item=document.createElement('span')
    const strong=document.createElement('b')
    strong.textContent=typeof value==='number' ? String(Number(value.toPrecision(7))) : value
    strong.title=String(value)
    item.append(names[i]+' ',strong)
    container.append(item)
  })
}

function render(){
  output()
  current.forEach((result,i)=>metrics($('metrics'+suffixes[i]),result))
  plot(current)
  const done=current.every(Boolean)
  $('summary').textContent=mode==='compare' && done ? difference(...current) : ''
  $('explanation').hidden=!done
  if(!done)return
  const errors=current.filter(r=>r.error)
  if(errors.length)message(errors.length===current.length?errors[0].error:'One overlay failed. The other result is available.',true)
  else message(current.length===1 && current[0].stats[0].startsWith('Empty ') ?
    'Empty result. Only the inputs are visible.' : 'Updated locally · Ctrl or ⌘ + Enter to run')
}

function read(){
  const [,op,arity,param]=operation()
  return {op,a:$('a').value,b:arity===2?$('b').value:'',n:param?$('amount').valueAsNumber:1,mode}
}
function stop(name){
  const job=workers.get(name)
  clearTimeout(job?.timeout)
  job?.worker.terminate()
  workers.delete(name)
}
function cancel(){
  revision++
  clearTimeout(timer)
  for(const [name,job] of workers)if(job.timeout || (mode!=='compare' && name!==mode))stop(name)
  current=mode==='compare'?[null,null]:[null]
  render()
}
function run(){
  cancel()
  const id=revision
  const state=read()
  message('Running…')
  const names=mode==='compare'?['default','ng']:[mode]
  names.forEach((name,i)=>{
    function finish(result){
      if(id!==revision)return
      const job=workers.get(name)
      if(job){
        clearTimeout(job.timeout)
        job.timeout=null
      }
      current[i]=result
      try {render()} catch(err){
        current[i]={error:err.message}
        render()
      }
    }
    function fail(error){
      if(id!==revision)return
      stop(name)
      finish({error})
    }
    try {
      if(!workers.has(name))workers.set(name,{worker:new Worker('./engine.js',{type:'module',name})})
      const job=workers.get(name)
      job.worker.onerror=()=>fail('Worker failed to start. Use a browser with WebAssembly GC.')
      job.worker.onmessage=({data})=>{if(data.id===id)finish(data.result)}
      job.timeout=setTimeout(()=>fail('Worker timed out. Try a simpler shape or run again.'),15000)
      job.worker.postMessage({id,state})
    } catch(err){fail(err.message)}
  })
}
function change(){
  controls()
  cancel()
  for(const suffix of suffixes)$('metrics'+suffix).textContent='Inputs changed'
  if ($('auto').checked) {
    message('Updating…')
    timer=setTimeout(run,180)
  } else message('Press Run to update the preview.')
}
function load(state){
  $('operation').value=state.op
  $('a').value=state.a
  $('b').value=state.b
  $('amount').value=String(state.n)
  mode=state.mode??'default'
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
      typeof state.a!=='string'||typeof state.b!=='string' ||
      (state.mode!==undefined && !modes.some(b=>b.dataset.mode===state.mode))) throw Error()
    const example=Object.keys(presets).find(id=>{
      const {op,a,b}=preset(id)
      return state.op===op && state.a===a && state.b===b
    })
    $('example').value=example || 'parcels'
    load(state)
  } catch {
    cancel()
    for(const suffix of suffixes)$('metrics'+suffix).textContent=''
    message('Invalid link. Choose an example or press Reset.',true)
  }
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
suffixes.forEach((suffix,i)=>{
  $('copy'+suffix).onclick=()=>copy(current[i][tab],$('copy'+suffix))
  $('use'+suffix).onclick=()=>{$('a').value=current[i].wkt;change()}
})
for(const button of modes)button.onclick=()=>{mode=button.dataset.mode;change()}
$('share').onclick=()=>{
  const state=read()
  const fragment=encodeURIComponent(JSON.stringify(state))
  if (!Number.isFinite(state.n)) return message('Enter a valid parameter before sharing.',true)
  if (fragment.length>8000) return message('These inputs are too long for a link. Copy the JavaScript instead.',true)
  copy(location.origin+location.pathname+'#'+fragment,$('share'))
}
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
$('auto').onchange=()=>{
  if($('auto').checked)run()
  else if($('metrics').textContent==='Inputs changed')change()
}
addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();run()}})
addEventListener('hashchange',fromLink)
fromLink()
