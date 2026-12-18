const $ = s => document.querySelector(s)
const data = JSON.parse($('#data').textContent)
const {groups,counts} = data
const nav = $('nav'), main = $('main'), search = $('input')
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const byPath = new Map(groups.map(g=>[g.path,g]))
const classes = groups.filter(g=>g.type)
const typeNames = new Map(classes.map(g=>[g.type,g]))
const short = g => g.path.split('.').at(-1)
const route = (path,item) => '#'+encodeURIComponent(path)+(item?'~'+encodeURIComponent(item.id):'')
const link = (path,label=path,item) => `<a href="${esc(route(path,item))}">${esc(label)}</a>`
const external = url => url?.startsWith('https://locationtech.github.io/jts/javadoc/') ?
  `<a class="minor" target="_blank" rel="noopener" href="${esc(url)}">Javadoc ↗</a>`:''
const chips = links => `<div class="tags">${links.join('')}</div>`
const section = s => `<div class="eyebrow">${esc(s)}</div>`
$('#version').innerHTML = `JTS ${esc(data.jts)} <b>v${esc(data.version)}</b>`
const namespaces = Object.create(null)
for(const g of classes) (namespaces[g.path.split('.').slice(0,-1).join('.')||'JTS']??=[]).push(g)
nav.innerHTML = section('Guide')+link('home','Overview')+link('recipes','Examples')+
  link('excluded','Excluded entries')+link('licenses','Licenses')+
  section('Package')+groups.filter(g=>!g.type).map(g=>link(g.path)).join('')+
  section('JTS namespaces')+Object.entries(namespaces).map(([name,list])=>
    `<details><summary>${esc(name)}</summary>${list.map(g=>link(g.path,short(g))).join('')}</details>`).join('')

function example(key) {
  const code = data.examples[key]
  const styled = esc(code).replace(/'[^'\n]*'|\/\/[^\n]*|\b(?:import|type|from|export|await|const|new|return|function)\b/g,
    s=>s.startsWith("'")?`<i>${s}</i>`:s.startsWith('//')?`<span>${s}</span>`:`<em>${s}</em>`)
  return `<section class="example"><div>${esc(key)}<button data-copy="${esc(key)}">Copy</button></div><pre>${styled}</pre></section>`
}
function home(){
  main.innerHTML = $('#intro').innerHTML
  $('#stats').innerHTML = [[counts.type,'types'],[counts.calls,'signatures'],[counts.field,'fields'],[counts.callback+counts.hook,'callbacks & hooks']]
    .map(([n,key])=>`<span><b>${n.toLocaleString('en')}</b> ${key}</span>`).join('')
  $('#sample').innerHTML = example('quickstart.ts')
  $('#api-tiles').innerHTML = [
    ['geom.Geometry','Geometry','Buffer, intersect and test spatial relationships.'],
    ['geom.GeometryFactory','GeometryFactory','Build shapes from coordinates and typed arrays.'],
    ['jts-wasm/geojson','GeoJSON','Read and write features with their metadata.'],
    ['jts-wasm/worker-pool','Worker pools','Run independent operations in parallel.']
  ].filter(([path])=>byPath.has(path)).map(([path,title,detail])=>
    `<a href="${route(path)}"><b>${title}</b><span>${detail}</span></a>`).join('')
}
function description(doc='') {
  return doc.split(/\n\n+|\n(?=@\w+)/).filter(Boolean).map(part=>{
    const formatted = esc(part).replace(/\x60([^\x60]+)\x60/g,'<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/^@(\w+) /,'<b>$1</b> ')
    return '<p>'+formatted.replace(/\n/g,' ')+'</p>'
  }).join('')
}
function signature(text) {
  return esc(text).replace(/[\w$]+/g,name=>{
    const g = typeNames.get(name)
    return g ? link(g.path,short(g)) : name
  })
}
function member(g,m) {
  const hash = route(g.path,m)
  const meta = [m.deprecated?'Deprecated':'',m.adapter,!m.doc && m.url?'Signature only':''].filter(Boolean).map(esc).join(' · ')
  return `<article id="${esc(hash.slice(1))}">
    <a class="permalink" aria-label="Link to ${esc(m.id)}" href="${esc(hash)}">#</a>
    <h3><span class="kind">${esc(m.kind)}</span>${link(g.path,m.name,m)}</h3>
    ${meta?'<p class="minor">'+meta+'</p>':''}
    <pre>${signature(m.signature)}</pre>${description(m.doc)}
    ${m.alias?'<details><summary>Explicit call</summary><pre>'+esc(m.alias)+'</pre></details>':''}
    ${external(m.url)}</article>`
}
function reference(g,id) {
  const {path,kind,bases,items,doc} = g
  const focus = items.find(i=>i.id===id)
  const inherited = (bases??[]).filter(p=>byPath.get(p).items.some(i=>i.kind==='instance'||i.kind==='helper'))
  const intro = doc?.split('\n\n')??[]
  const more = intro.length>1 ? '<details><summary>Full description</summary>'+description(intro.slice(1).join('\n\n'))+'</details>' : ''
  main.innerHTML = section(g.type?'jts.'+path:kind)+`<h1>${esc(short(g))}</h1>`+
    (g.type?`<span class="kind">${esc(kind)}</span> ${external(g.url)}`:'')+
    description(intro[0])+more+
    (inherited.length?'<h3>Inherited members</h3>'+chips(inherited.map(p=>link(p))):'')+
    `<h2>Members <small>${items.length}</small></h2>`+
    chips([...new Map(items.map(m=>[m.name,link(path,m.name,m)])).values()])+
    items.map(m=>member(g,m)).join('')
  if(focus){
    const card=document.getElementById(route(path,focus).slice(1))
    card.classList.add('focused')
    card.scrollIntoView()
  }
}
const index = groups.flatMap(g=>[undefined,...g.items].map(item=>{
  const label = item?g.path+'.'+item.name:g.path
  return {label,g,item,terms:[label,item?.path,item?.id,item?.signature].join(' ').toLowerCase()}
}))
function find(query) {
  const q=query.trim().toLowerCase().replace(/^jts\.(?!values)/,'')
  const words=q.split(/\s+/)
  const list=index.filter(r=>words.every(w=>r.terms.includes(w)))
  const score=r=>r.label.toLowerCase()===q?0:r.label.toLowerCase().endsWith('.'+q)?1:r.terms.startsWith(q)?2:3
  list.sort((a,b)=>score(a)-score(b)||a.label.localeCompare(b.label,'en'))
  const excluded = data.excluded.filter(r=>words.every(w=>(r.id+' '+r.reason).toLowerCase().includes(w)))
  main.innerHTML = section('Search')+`<h2>${list.length} results for “${esc(query)}”</h2>`+
    (excluded.length?link('excluded','Show '+excluded.length+' excluded entries',{id:query}):'')+
    '<div id="results"></div>'
  let start=0
  function show(){
    $('#more')?.remove()
    $('#results').insertAdjacentHTML('beforeend',list.slice(start,start+80).map(({label,g,item})=>
      `<a class="line" href="${esc(route(g.path,item))}"><span class="kind">${esc(item?.kind??g.kind)}</span>${esc(label)}<small>${esc(item?.signature??g.doc?.split('\n')[0]??'')}</small></a>`).join(''))
    start+=80
    if(start<list.length){
      main.insertAdjacentHTML('beforeend','<button id="more">Show more</button>')
      $('#more').onclick=show
    }
  }
  show()
}
function menu(open){
  document.body.classList.toggle('open',open)
  $('#menu').setAttribute('aria-expanded',String(open))
}
function render(){
  const [path,id] = location.hash.slice(1).split(/~(.*)/).map(s=>{try{return decodeURIComponent(s)}catch{return ''}})
  const group=byPath.get(path)
  menu(false)
  search.value=''
  scrollTo(0,0)
  document.title=(group?.path??'API reference')+' · JTS Wasm'
  for(const a of nav.querySelectorAll('a')){
    const active = a.hash===route(path||'home')
    a.classList.toggle('active',active)
    if(active&&a.closest('details')){
      a.closest('details').open=true
      if(a.offsetTop>$('aside').scrollTop+innerHeight-120||a.offsetTop<$('aside').scrollTop)
        $('aside').scrollTop=a.offsetTop-140
    }
  }
  if(group)reference(group,id)
  else if(path==='recipes')main.innerHTML=section('Guide')+'<h1>Examples</h1><h2>Start an engine</h2>'+
    '<p>Use Node 24 with the installed package. Coordinates are planar. Keep geometries in the engine that created them.</p>'+example('quickstart.ts')+
    '<h2>Clip parcels and preserve properties</h2><p>Call <code>survey(engine)(7)</code> to clip a courtyard and a second parcel against a seven-metre strip. The affected area is 19 m². The result includes a GeoJSON collection and WKB input for workers.</p>'+example('parcels.ts')+
    '<h2>Load workers with Vite</h2><p>Use <code>await init(wasmURL)</code> and <code>await startPool()</code> in a browser. Pass WKB to independent jobs. Call <code>pool.terminate()</code> when finished.</p>'+example('worker.ts')+example('vite.config.js')
  else if(path==='excluded')main.innerHTML=section('Coverage')+'<h1>Excluded entries</h1><p>Includes types, fields, hooks and abstract constructors. These entries have no callable binding.</p>'+
    (id?link('excluded','View all'):'')+data.excluded.filter(m=>!id||id.toLowerCase().split(/\s+/).every(w=>(m.id+' '+m.reason).toLowerCase().includes(w))).map(m=>`<div class="line">${esc(m.id)}<small>${esc(m.reason)}</small></div>`).join('')
  else if(path==='licenses')main.innerHTML=section('Build information')+'<h1>Licenses</h1><p>Archive SHA-256</p><pre>'+esc(data.sha256)+'</pre>'+
    Object.entries(data.notices).map(([k,v])=>'<h2>'+esc(k)+'</h2><pre>'+esc(v)+'</pre>').join('')
  else home()
}
search.oninput=()=>{
  menu(false)
  scrollTo(0,0)
  if(search.value.trim())find(search.value)
  else render()
}
$('#menu').onclick=()=>menu(!document.body.classList.contains('open'))
document.addEventListener('keydown',event=>{
  if(event.key==='/'&&document.activeElement!==search){event.preventDefault();search.focus();search.select()}
  if(event.key==='Escape'){render();search.blur()}
  if(event.key==='Enter'&&document.activeElement===search)$('#results a')?.click()
})
document.addEventListener('click',async event=>{
  const a=event.target.closest('a')
  if(a?.hash&&a.hash===location.hash&&a.origin===location.origin){event.preventDefault();render()}
  const button=event.target.closest('[data-copy]')
  if(button){
    try{
      await navigator.clipboard.writeText(data.examples[button.dataset.copy])
      button.textContent='Copied'
    }catch{
      getSelection().selectAllChildren(button.closest('section').querySelector('pre'))
      button.textContent='Selected'
    }
    setTimeout(()=>button.textContent='Copy',1800)
  }
})
addEventListener('hashchange',render)
render()
