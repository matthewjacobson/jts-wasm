// Draw only numeric XY data. Group each polygon's rings in a single even-odd path.
function parts(g) {
  if (!g) return []
  if (g.type==='GeometryCollection') return g.geometries.flatMap(parts)
  const {type,coordinates:c} = g
  if (!c.length) return []
  if (type.startsWith('Multi')) return c.flatMap(coordinates=>parts({type:type.slice(5),coordinates}))
  return [{type,rings:type==='Polygon' ? c : [type==='Point' ? [c] : c]}]
}
const fmt = n=>Number(n.toPrecision(6)).toString()
export function preview(...plots) {
  const layers = [...document.querySelectorAll('[data-layer]')]
  let panels = [], points = [], x=0,y=0,scale=1,drag
  const paints = ['#3479bd','#d47812','#00725d']
  function draw() {
    panels.forEach((shapes,i)=>paint(plots[i],shapes))
  }
  function paint(svg,shapes) {
    const {width:w,height:h} = svg.getBoundingClientRect()
    const convert = ([a,b])=>[w/2+(a-x)*scale,h/2-(b-y)*scale]
    const step = 10**Math.floor(Math.log10(55/scale))
    const unit = [1,2,5,10].map(n=>n*step).find(n=>n*scale>=54) || step*10
    const size = unit*scale
    const [ox,oy] = convert([0,0])
    const bar = svg.parentNode.querySelector('.scale')
    bar.style.width = size+'px'
    bar.textContent = fmt(unit)+' u'
    let html = `<defs>
      <pattern id="${svg.id}-grid" width="${size}" height="${size}" x="${ox%size}" y="${oy%size}" patternUnits="userSpaceOnUse">
        <path d="M0 ${size}V0H${size}" stroke="#d9e6e3" fill="none" stroke-width="1.6"/>
        <circle cx="${size/2}" cy="${size/2}" r="1" fill="#d7e2df"/>
      </pattern>
      <pattern id="${svg.id}-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(36)">
        <rect width="8" height="8" fill="#67d5b9" opacity=".55"/><path d="M0 0V8" stroke="#087961" stroke-width="2.5"/>
      </pattern></defs><rect width="100%" height="100%" fill="url(#${svg.id}-grid)"/>`
    shapes.forEach((group,i)=>{
      if (layers[i].getAttribute('aria-pressed')==='false') return
      const paint = paints[i]
      html += `<g stroke="${paint}" stroke-linejoin="round" stroke-linecap="round" stroke-width="${i===2?3:2}">`
      for (const {type,rings} of group) {
        const polygon = type==='Polygon'
        if (type!=='Point') {
          const path = rings.filter(r=>r.length).map(r=>'M'+r.map(convert).join('L')+(polygon?'Z':'')).join('')
          const fill = polygon ? (i===2?`url(#${svg.id}-hatch)`:paint+'29') : 'none'
          if (panels.length===2 && i===2)
            html += `<path d="${path}" fill="none" stroke="white" stroke-width="6"/>`
          html += `<path d="${path}" fill="${fill}" fill-rule="evenodd"/>`
        }
        if (type==='Point' || (points.length<160 && i!==2)) {
          for (const ring of rings) for (const p of ring) {
            const [cx,cy] = convert(p)
            html += `<circle cx="${cx}" cy="${cy}" r="${type==='Point'?5:3.5}" fill="${i===2?paint:'white'}"/>`
          }
        }
      }
      html+='</g>'
    })
    const first=shapes[2]?.[0]?.rings[0]?.[0]
    if(panels.length===2 && first && layers[2].getAttribute('aria-pressed')==='true'){
      const [cx,cy]=convert(first)
      html+=`<circle class="first" cx="${cx}" cy="${cy}" r="6" stroke="white" stroke-width="2" fill="#133739"/>`
    }
    svg.innerHTML = html
  }
  function fit(){
    const svg=plots[0]
    let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity
    for (const [a,b] of points){
      left=Math.min(a,left);right=Math.max(a,right)
      bottom=Math.min(b,bottom);top=Math.max(b,top)
    }
    x=points.length?(left+right)/2:0
    y=points.length?(top+bottom)/2:0
    const span = (right-left || top-bottom) && points.length
    scale = span ? Math.min(Math.max(1,svg.clientWidth-52)/(right-left),Math.max(1,svg.clientHeight-72)/(top-bottom)) : 30
    draw()
  }
  function zoom(factor) {scale*=factor; draw()}
  document.querySelector('#plus').onclick=()=>zoom(1.35)
  document.querySelector('#minus').onclick=()=>zoom(1/1.35)
  document.querySelector('#fit').onclick=fit
  for(const layer of layers) layer.onclick=()=>{
    layer.setAttribute('aria-pressed',String(layer.getAttribute('aria-pressed')!=='true'))
    draw()
  }
  for (const svg of plots){
    const coords=svg.parentNode.querySelector('.xy')
    svg.onpointerdown=e=>{
      svg.setPointerCapture(e.pointerId)
      drag={sx:e.clientX,sy:e.clientY,x,y}
    }
    svg.onlostpointercapture=()=>{drag=null}
    svg.onpointermove=e=>{
      if(drag){
        x=drag.x-(e.clientX-drag.sx)/scale
        y=drag.y+(e.clientY-drag.sy)/scale
        draw()
      }
      const r=svg.getBoundingClientRect()
      coords.textContent=fmt(x+(e.clientX-r.left-r.width/2)/scale)+' , '+fmt(y-(e.clientY-r.top-r.height/2)/scale)
    }
    svg.onpointerleave=()=>{coords.textContent='Drag to pan'}
  }
  new ResizeObserver(fit).observe(plots[0])
  return results=>{
    const inputs=results.find(r=>r?.inputs)?.inputs || [null,null]
    panels=results.map(result=>[...inputs,result?.geometry].map(parts))
    points=panels.flat(2).flatMap(s=>s.rings.flat())
    if (points.some(([a,b])=>![a,b].every(n=>Number.isFinite(n)&&Math.abs(n)<1e100))) {
      throw Error('The preview requires finite XY coordinates below 1e100.')
    }
    layers[1].hidden=!panels[0][1].length
    layers[2].hidden=!panels.some(shapes=>shapes[2].length)
    fit()
  }
}
