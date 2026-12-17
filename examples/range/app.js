import source from './worker.txt'
import notices from './notices.txt'
import {projection,transform,polys,mile} from './spatial.js'
import {map} from './map.js'
const $=id=>document.getElementById(id)
const icons={
  help:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M9 9a3 3 0 1 1 4.4 2.7C12 12.5 12 13 12 14m0 3v.1',
  pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
  down:'m6 9 6 6 6-6',upload:'M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6',download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  reset:'M3 4v6h6M4 9a8.5 8.5 0 1 1 0 7',sort:'M9 5h12M9 11h8M9 17h4M4 4v16m-3-3 3 3 3-3',
  layers:'m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',plus:'M12 5v14M5 12h14',minus:'M5 12h14',
  focus:'M20 12a8 8 0 1 0-16 0 8 8 0 0 0 16 0M12 1v5m0 12v5M1 12h5m12 0h5M12 11v2',fit:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  close:'M6 6l12 12M18 6 6 18',cursor:'M4 3l6 18 2-8 8-3z'
}
for(const i of document.querySelectorAll('i[data-icon]'))i.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[i.dataset.icon]+'"/></svg>'
const cities=[
  ['Atlanta, GA',33.749,-84.388],['Austin, TX',30.2672,-97.7431],['Boston, MA',42.3601,-71.0589],
  ['Charlotte, NC',35.2271,-80.8431],['Chicago, IL',41.8781,-87.6298],['Dallas, TX',32.7767,-96.797],
  ['Denver, CO',39.7392,-104.9903],['Detroit, MI',42.3314,-83.0458],['Houston, TX',29.7604,-95.3698],
  ['Kansas City, MO',39.0997,-94.5786],['Las Vegas, NV',36.1699,-115.1398],['Los Angeles, CA',34.0522,-118.2437],
  ['Miami, FL',25.7617,-80.1918],['Minneapolis, MN',44.9778,-93.265],['Nashville, TN',36.1627,-86.7816],
  ['New Orleans, LA',29.9511,-90.0715],['New York, NY',40.7128,-74.006],['Philadelphia, PA',39.9526,-75.1652],
  ['Phoenix, AZ',33.4484,-112.074],['Portland, OR',45.5152,-122.6784],['Salt Lake City, UT',40.76,-111.89],
  ['San Diego, CA',32.7157,-117.1611],['San Francisco, CA',37.7749,-122.4194],['Seattle, WA',47.6062,-122.3321],
  ['St. Louis, MO',38.627,-90.1994],['Washington, DC',38.9072,-77.0369]
]
let meta,result,revision=0,busy=false,pending,loading=true,sort='area',filename,timer
const model={label:'mi',unit:mile}
const ready=()=>meta&&!loading
const format=value=>value.toLocaleString('en-US',{maximumFractionDigits:value<10?2:0})
const surface=km2=>km2>0&&km2/model.unit**2<0.01?'<0.01':format(km2/model.unit**2)
const percent=v=>v>0&&v<0.005?'<1%':v<.999999&&v>=.995?'>99%':Math.round(v*100)+'%'
const coordinate=([x,y])=>y.toFixed(4)+', '+x.toFixed(4)
const chart=map((site,done)=>position(site,null,done),hover)
const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
const worker=new Worker(url)
function notify(message){
  $('toast').textContent=message
  $('toast').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>$('toast').hidden=true,5000)
}
function menuClose(){
  for(const b of document.querySelectorAll('[aria-expanded=true]')){
    b.setAttribute('aria-expanded','false')
    b.nextElementSibling.hidden=true
  }
}
document.addEventListener('click',e=>{if(!e.target.closest('.pop'))menuClose()})
document.onkeydown=e=>{if(e.key==='Escape')menuClose()}
for(const key of ['place','layer','export','sort'])$(key).onclick=()=>{
  if(!ready())return
  const b=$(key),open=b.nextElementSibling.hidden
  menuClose()
  if(open){
    b.setAttribute('aria-expanded','true')
    b.nextElementSibling.hidden=false
    if(key==='place'){
      $('search').value=''
      choices();$('search').focus()
    }
  }
}
function choices(){
  const value=$('search').value.trim().toLowerCase()
  $('choices').replaceChildren()
  function option(name,site){
    const b=document.createElement('button')
    b.textContent=name
    b.onclick=()=>{menuClose();position(site,name,true);$('place').focus()}
    $('choices').append(b)
  }
  const parts=value.split(/\s*,\s*/)
  if(parts.length===2&&parts.every(s=>s&&Number.isFinite(Number(s)))){
    const site=parts.reverse().map(Number)
    option(coordinate(site),site)
  }else{
    if(meta.builtin){
      for(const [name,y,x] of cities)if(name.toLowerCase().includes(value))option(name,[x,y])
    }else{
      for(const f of meta.features.filter(f=>f.name.toLowerCase().includes(value)).slice(0,50))
        option(f.name,projection(meta.origin).inverse(f.label))
    }
  }
  if(!$('choices').childElementCount)$('choices').innerHTML='<p>Try a listed location or enter coordinates like 38.63, -90.20.</p>'
}
$('search').oninput=choices
$('search').onkeydown=e=>{if(e.key==='Enter')$('choices').querySelector('button')?.click()}

function controls(){
  const {label,unit,km,name,site}=model
  $('placeName').textContent=name||coordinate(site)
  $('place').title=coordinate(site)
  const min=label==='mi' ? .062 : .1
  const maxRange=Number((model.maxKm/unit).toFixed(3))
  $('distance').min=min
  $('distance').max=label==='mi'?1000:1609.344
  $('distance').value=Number((km/unit).toFixed(3))
  $('min').textContent=min+' '+label
  $('max').textContent=format(maxRange)+' '+label
  $('slider').min=min
  $('slider').max=maxRange
  $('slider').step='any'
  $('slider').value=km/unit
  $('slider').style.setProperty('--value',(km/unit-min)/(maxRange-min)*100+'%')
  $('slider').setAttribute('aria-valuetext',$('distance').value+' '+label)
}
function render(){
  const {unit,label}=model
  $('area').textContent=surface(result.area)
  $('areaUnit').textContent=label+'²'
  $('surface').textContent='Area ('+label+'²)'
  $('count').textContent=result.results.length
  $('countLabel').textContent=meta.builtin&&!result.results.some(r=>meta.features[r.id].code==='DC')?'States reached':'Regions reached'
  $('regionLabel').textContent=meta.builtin?'State':'Region'
  $('heading').textContent=$('regionLabel').textContent+' coverage'
  $('rows').replaceChildren()
  const ordered=[...result.results]
  if(sort==='share')ordered.sort((a,b)=>b.share-a.share)
  if(sort==='name')ordered.sort((a,b)=>meta.features[a.id].name.localeCompare(meta.features[b.id].name))
  for(const {id,area,share} of ordered){
    const f=meta.features[id]
    const b=document.createElement('button')
    b.className='entry';b.dataset.id=id
    b.title=f.name+' · '+percent(share)+' covered · Zoom to region'
    b.innerHTML='<span class="name"></span><span class="ratio"><b><em></em></b><span></span></span><span></span>'
    b.firstChild.textContent=f.name
    b.querySelector('em').style.width=share*100+'%'
    b.querySelector('.ratio span').textContent=percent(share)
    b.lastChild.textContent=surface(area)
    b.onmouseenter=()=>chart.highlight(id)
    b.onmouseleave=()=>chart.highlight(null)
    b.onclick=()=>{chart.focus(id);$('map').scrollIntoView({block:'nearest'})}
    $('rows').append(b)
  }
  if(!ordered.length)$('rows').innerHTML='<p>No regions intersect this radius. Increase it or move the center.</p>'
  for(const b of document.querySelectorAll('[data-sort]'))b.classList.toggle('selected',b.dataset.sort===sort)
}
function hover(id){
  chart.highlight(id)
  $('rows').querySelector('.hot')?.classList.remove('hot')
  if(id==null)return
  $('rows').querySelector('[data-id="'+id+'"]')?.classList.add('hot')
  const row=result.results.find(f=>f.id===id)
  return meta.features[id].name+' · '+(row?percent(row.share)+' covered':'Outside radius')
}
function request(args){
  $('status').textContent=args.load?'Reading regions…':'Calculating…'
  $('dot').classList.add('busy')
  $('export').disabled=true
  pending={id:++revision,...args}
  dispatch()
}
function dispatch(){
  if(!busy&&pending){
    busy=true;worker.postMessage(pending);pending=null
  }
}
function change(){
  controls()
  chart.preview(model)
  request({site:model.site,km:model.km,name:model.name})
}
function position(site,name,done){
  if(!ready())return
  const [x,y]=site
  if(!site.every(Number.isFinite)||Math.abs(y)>85||Math.abs(x)>180||Math.abs(x-meta.origin[0])>70||Math.abs(y-meta.origin[1])>55){
    if(done)notify('Choose a center closer to this layer.')
    return
  }
  model.site=site
  model.name=name
  if(name)chart.reveal(site)
  change()
}
function load(text,name){
  loading=true
  filename=name
  $('import').disabled=true
  request({load:true,text})
}
worker.onmessage=({data})=>{
  busy=false
  if(data.id!==revision){dispatch();return}
  loading=false
  $('import').disabled=false
  $('dot').classList.remove('busy')
  if(data.error){
    notify(data.error)
    if(!result){$('loading').textContent='Unable to open this map.';$('status').textContent='Map error';return}
    Object.assign(model,{site:result.site,km:result.km,name:result.name})
    chart.preview(model)
  }else{
    if(data.meta){
      meta=data.meta
      Object.assign(model,meta.start)
      model.maxKm=mile*(meta.builtin?1000:Math.min(1000,Math.max(1,Math.ceil(meta.start.km*4/mile))))
      $('layerName').textContent=filename||'US states'
      $('layer').title=$('layerName').textContent
      $('rows').scrollTop=0
    }
    result={...data.result,name:model.name}
    chart.update(data.meta,result,model)
    $('loading').hidden=true
  }
  controls();render()
  $('export').disabled=!result.results.length
  $('status').textContent=meta.features.length+' regions · '+result.ms.toFixed(1)+' ms'
}
worker.onerror=e=>{
  console.error(e.message,e.lineno,e.colno)
  $('loading').textContent='Unable to start WebAssembly. Try a current browser.'
  $('loading').hidden=false;$('status').textContent='Engine unavailable'
  $('export').disabled=true
}
$('reset').onclick=()=>{
  if(!ready())return
  Object.assign(model,meta.start)
  $('rows').scrollTop=0
  chart.fit();change()
}
$('slider').oninput=e=>{
  if(!ready())return
  const step=e.target.max>100?1:.1
  const value=Math.round(+e.target.value/step)*step
  model.km=Math.max(.1,Math.min(model.maxKm,value*model.unit))
  change()
}
$('distance').onchange=e=>{
  if(!ready())return
  const value=e.target.valueAsNumber
  if(!Number.isFinite(value)||value<Number(e.target.min)||value>Number(e.target.max)){
    notify('Enter a radius between '+e.target.min+' and '+e.target.max+' '+model.label+'.')
    controls();return
  }
  model.km=Math.max(.1,value*model.unit)
  model.maxKm=Math.max(model.maxKm,model.km)
  change()
}
$('distance').onkeydown=e=>{if(e.key==='Enter')e.target.blur()}
$('unit').onchange=e=>{
  model.label=e.target.value;model.unit=model.label==='mi'?mile:1
  if(meta){controls();chart.preview(model);render()}
}
for(const b of document.querySelectorAll('[data-sort]'))b.onclick=()=>{
  sort=b.dataset.sort;menuClose();render();$('rows').scrollTop=0
}
$('import').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  if(file.size>8000000)return notify('Choose a GeoJSON file smaller than 8 MB.')
  try{load(await file.text(),file.name)}catch{notify('Could not read this file.')}
}
$('restore').onclick=()=>{menuClose();load()}
$('help').onclick=$('credits').onclick=()=>{menuClose();$('info').showModal()}
$('close').onclick=()=>$('info').close()
$('notices').textContent=notices
// GeoJSON uses counterclockwise shells and clockwise holes.
function geographic(geometry,inverse){
  const out=transform(geometry,inverse)
  for(const polygon of polys(out))for(const [index,ring] of polygon.entries()){
    const [x,y]=ring[0]
    let signed=0
    for(let i=1;i<ring.length;i++){
      const [a,b]=ring[i-1],[c,d]=ring[i]
      signed+=(a-x)*(d-y)-(b-y)*(c-x)
    }
    if((signed>0)!==(index===0))ring.reverse()
  }
  return out
}
function download(ext){
  menuClose()
  if(!result||busy||!result.results.length)return
  const {site,km,results}=result
  const {inverse}=projection(meta.origin)
  const properties=({id,area,share})=>({name:meta.features[id].name,region_id:id+1,covered_km2:area,
    region_km2:meta.features[id].area,covered_mi2:area/mile**2,region_mi2:meta.features[id].area/mile**2,
    coverage_pct:share*100,longitude:site[0],latitude:site[1],radius_km:km,radius_mi:km/mile})
  let blob
  if(ext==='csv'){
    const field=v=>typeof v==='string'?'"'+(/^[\s]*[=+@-]/.test(v)?"'":'')+v.replaceAll('"','""')+'"':v
    const lines=results.map(r=>Object.values(properties(r)).map(field).join(','))
    blob=new Blob([[Object.keys(properties(results[0])).join(','),...lines].join('\r\n')],{type:'text/csv;charset=utf-8'})
  }else{
    const features=results.map(r=>({type:'Feature',properties:properties(r),geometry:geographic(r.geometry,inverse)}))
    blob=new Blob([JSON.stringify({type:'FeatureCollection',features})],{type:'application/geo+json'})
  }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download='range-coverage.'+ext;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('csv').onclick=()=>download('csv')
$('geo').onclick=()=>download('geojson')
load()
