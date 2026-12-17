import {projection,circle,transform,polys,extent,midpoint,mile} from './spatial.js'
import states from './states.json' with {type:'json'}

function imported(data){
  const features=data?.type==='FeatureCollection'?data.features:[data]
  if(!Array.isArray(features)||!features.length||features.length>2000)throw Error('Choose a file with 1–2,000 polygons or multipolygons.')
  let n=0
  return features.map((item,i)=>{
    const geometry=item?.type==='Feature'?item.geometry:item
    const props=item?.properties??{}
    const name=String(props.name??props.NAME??item?.id??'Region '+(i+1)).slice(0,80)
    const fail=()=>{throw Error('Expected closed Polygon or MultiPolygon rings in longitude, latitude at feature '+(i+1)+'.')}
    if(!['Polygon','MultiPolygon'].includes(geometry?.type)||!Array.isArray(geometry.coordinates)||!geometry.coordinates.length)fail()
    for(const p of polys(geometry)){
      if(!Array.isArray(p)||!p.length)fail()
      for(const r of p){
        if(!Array.isArray(r)||r.length<4)fail()
        for(const v of r){
          if(!Array.isArray(v)||!Number.isFinite(v[0])||!Number.isFinite(v[1])||Math.abs(v[0])>180||Math.abs(v[1])>85)fail()
          if(++n>150000)throw Error('Choose a smaller layer with up to 150,000 positions.')
        }
        if(r[0][0]!==r.at(-1)[0]||r[0][1]!==r.at(-1)[1])fail()
      }
    }
    return {name,code:String(i+1),geometry}
  })
}

export function layer(e,text){
  const builtin=text===undefined
  const rows=builtin?states.map(({name,code,wkt})=>({name,code,geometry:e.parse(wkt)})):imported(JSON.parse(text))
  const bounds=extent(rows.map(r=>r.geometry))
  if(bounds[2]-bounds[0]>90||bounds[3]-bounds[1]>70)throw Error('Use regional data within 90° longitude and 70° latitude, away from the dateline.')
  const origin=builtin?[-96,38]:midpoint(bounds)
  const {forward,inverse}=projection(origin)
  const features=rows.map(({code,name,geometry},id)=>{
    const g=transform(geometry,forward)
    const shape=e.geometry(g)
    if(!shape.isValid()||!(shape.getArea()>0))throw Error('Invalid or empty polygon in '+name+'. Check for self-intersections.')
    const label=e.point(shape)
    return {id,name,code,geometry:g,label,area:shape.getArea(),shape}
  })
  const shapes=features.map(f=>f.shape),index=e.index(shapes)
  const box=extent(features.map(f=>f.geometry))
  const span=Math.max(box[2]-box[0],box[3]-box[1])
  const start=builtin?{site:[-90.1994,38.627],km:350*mile,name:'St. Louis, MO'}:
    {site:inverse(midpoint(box)),km:Math.min(1000,Math.max(0.1,span/4)),name:'Layer center'}
  const meta={builtin,origin,box,start,features:features.map(({shape,...f})=>f)}
  function analyze(site,km){
    const begin=performance.now()
    const ring=circle(site,km,forward)
    const zone=e.zone(ring)
    if(!zone.isValid())throw Error('Move the site closer to your layer.')
    const ids=index.query(zone),clips=[],results=[]
    for(const id of ids){
      const f=features[id],cut=f.shape.intersection(zone)
      const area=cut.getArea()
      if(!area)continue
      if(!cut.isValid())throw Error('Invalid clipping result for '+f.name+'.')
      const geo=e.exportGeometry(cut)
      // Tangent components may contribute isolated lines or points.
      const parts=g=>g.type==='GeometryCollection'?g.geometries.flatMap(parts):
        g.type==='Polygon'||g.type==='MultiPolygon'?polys(g):[]
      const polygons=parts(geo)
      const geometry=polygons.length===1?{type:'Polygon',coordinates:polygons[0]}:{type:'MultiPolygon',coordinates:polygons}
      if(!builtin)clips.push(geo.type==='GeometryCollection'?e.geometry(geometry):cut)
      results.push({id,geometry,area,share:Math.min(1,area/f.area)})
    }
    // RangeOracle verifies disjoint interiors for the checksum-pinned sample.
    // Imported regions may overlap, so count their union only once.
    const area=builtin?results.reduce((sum,r)=>sum+r.area,0):
      clips.length?e.union(clips).getArea():0
    if(!Number.isFinite(area)||area>zone.getArea()*(1+1e-7))throw Error('Could not verify the covered area.')
    results.sort((a,b)=>b.area-a.area||a.id-b.id)
    return {site,km,area,ring,results,candidates:ids.length,ms:performance.now()-begin}
  }
  return {meta,analyze}
}
