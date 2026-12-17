import {Map, setWorkerUrl, setWorkerCount} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import GeoJSON from 'ol/format/GeoJSON.js'
import VectorSource from 'ol/source/Vector.js'
import {area, bbox, feature, featureCollection} from '@turf/turf'
import {open, prepare} from './workloads.js'

const select = document.querySelector('select')
const output = document.querySelector('output')
const help = document.querySelector('p')
const buttons = document.querySelectorAll('button')
const data = await (await fetch('./cases.json')).json()
const lonlat = a => typeof a[0] === 'number' ? [4.9+a[0]/77000,46.16+a[1]/111000] : a.map(lonlat)
const project = ({lng,lat}) => [(lng-4.9)*77000,(lat-46.16)*111000]
const convert = (g,i) => feature({...g,coordinates:lonlat(g.coordinates)}, {part:i%2}, {id:i})
const format = new GeoJSON({featureProjection:'EPSG:3857'})
const source = new VectorSource()

setWorkerUrl(worker)
setWorkerCount(1)
const map = new Map({container:'map',style:{version:8,sources:{},layers:[]},attributionControl:false})
map.on('error', e => { throw e.error })
await map.once('load')
map.addSource('parcels',{type:'geojson', data:featureCollection(data.parcels.map((p,i)=>convert(p.geometry,i)))})
map.addLayer({id:'outlines',type:'line',source:'parcels',paint:{'line-color':'#a1aea0','line-width':1}})
map.addSource('selection',{type:'geojson',data:featureCollection([])})
map.addLayer({id:'fill',type:'fill',source:'selection',paint:{
  'fill-color':['case',['==',['get','part'],0],'#329782','#f7b251'],'fill-opacity':0.78}})
map.addLayer({id:'edges',type:'line',source:'selection',paint:{'line-color':'#173e39','line-width':1.5}})

let run, mode = 'analyze', split, point, selection, revision = 0
function show(name, custom) {
  mode = name
  point = null
  const current = ++revision
  buttons.forEach(b => b.setAttribute('aria-pressed', String(b.id === name)))
  let shapes, message
  if (name === 'analyze') {
    const row = run(name,[custom || data.analyze[0]])[0]
    if (row.error) throw Error(row.error)
    shapes = row.clips.map(([,g]) => g)
    selection = row.clips.map(([id]) => data.parcels.findIndex(p => p.id === id))
    message = row.neighbors.length+' edge neighbors of the seed parcel. Click another parcel to search around it.'
  } else if (name === 'cleanup') {
    const item = data.cleanup[0], row = run(name,[item])[0]
    if (row.error) throw Error(row.error)
    shapes = [row.result]
    message = 'Simplified to 0.35 m and rounded to a 0.1 m grid. Source parcel '+item.id+'.'
  } else {
    if (name === 'edit' || !split) split = run('edit',[custom || data.edit[0]])[0]
    if (split.error) throw Error(split.error)
    shapes = name === 'edit' ? split.pieces : [split.merged]
    message = name === 'edit' ? 'Click twice across this parcel to draw another cut. Endpoints snap within 0.1 m.' : 'Recombined with polygon union.'
  }
  source.clear()
  source.addFeatures(format.readFeatures(featureCollection(shapes.map(convert))))
  const fc = format.writeFeaturesObject(source.getFeatures())
  if (fc.features.length !== shapes.length) throw Error('Lost features in OpenLayers')
  map.getSource('selection').setData(fc)
  if (shapes.length) map.fitBounds(bbox(fc),{padding:50,duration:0,maxZoom:20})
  output.textContent = shapes.length+(shapes.length===1 ? ' shape' : ' shapes')+' · '+Math.round(area(fc)).toLocaleString('en-US')+' m²'
  help.textContent = message
  delete output.dataset.ready
  map.once('idle', () => {
    if (current !== revision) return
    output.dataset.rendered = String(map.queryRenderedFeatures({layers:['fill']}).length)
    output.dataset.revision = String(current)
    output.dataset.ready = select.value+'-'+name
  })
}

map.on('click', e => {
  if (mode === 'analyze') {
    const [hit] = map.queryRenderedFeatures(e.point,{layers:['fill']})
    if (!hit) return
    const seed = selection[hit.id]
    if (seed != null) show(mode,{seed,center:{type:'Point',coordinates:project(e.lngLat)}})
  } else if (mode === 'edit') {
    if (!point) { point = project(e.lngLat); help.textContent = 'Choose the second endpoint.' }
    else show(mode,{seed:data.edit[0].seed,line:{type:'LineString',coordinates:[point,project(e.lngLat)]}})
  }
})
async function start() {
  select.disabled = true
  buttons.forEach(b => b.disabled = true)
  run = prepare(await open(select.value),data)
  split = null
  show(mode)
  select.disabled = false
  buttons.forEach(b => b.disabled = false)
}
buttons.forEach(b => b.onclick = () => show(b.id))
select.onchange = start
await start()
