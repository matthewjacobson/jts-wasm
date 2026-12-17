import {projection,extent,midpoint,polys,circle} from './spatial.js'

const $=id=>document.getElementById(id)
const canvas=$('canvas'),ctx=canvas.getContext('2d')
const pathOf=rings=>{
  const path=new Path2D()
  for(const ring of rings){
    path.moveTo(...ring[0])
    for(let i=1;i<ring.length;i++)path.lineTo(...ring[i])
    path.closePath()
  }
  return path
}
const path=g=>pathOf(polys(g).flat())
const clamp=(n,a,b)=>Math.min(Math.max(n,a),b)
export function map(onMove,onHover){
  let width,height,ratio,meta,proj,view,base,baseScale,area,drawn=[],active,drag,unit,km,site,label
  const pointers=new Map()
  const pixel=([x,y])=>[(x-view.x)*view.k+width/2,(view.y-y)*view.k+height/2]
  const world=([x,y])=>[(x-width/2)/view.k+view.x,view.y-(y-height/2)/view.k]
  const point=e=>{
    const rect=canvas.getBoundingClientRect()
    return [e.clientX-rect.left,e.clientY-rect.top]
  }
  function framing(box,pad){
    const [x,y]=midpoint(box)
    return {x,y,k:Math.min(Math.max(1,width-pad)/(box[2]-box[0]),Math.max(1,height-120)/(box[3]-box[1]))}
  }
  function fit(box=meta.box){
    view=framing(box,width<600?26:80)
    view.k=clamp(view.k,baseScale*.6,baseScale*150)
    paint()
  }
  function zoom(factor,anchor=[width/2,height/2]){
    if(!meta)return
    const before=world(anchor)
    view.k=clamp(view.k*factor,baseScale*.6,baseScale*150)
    const after=world(anchor)
    view.x+=before[0]-after[0];view.y+=before[1]-after[1]
    paint()
  }
  function outline(p,fill,stroke,weight){
    if(fill){ctx.fillStyle=fill;ctx.fill(p,'evenodd')}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=weight/view.k;ctx.stroke(p)}
  }
  function paint(){
    if(!view||!site)return
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.clearRect(0,0,width,height)
    ctx.save()
    ctx.translate(width/2,height/2)
    ctx.scale(view.k,-view.k)
    ctx.translate(-view.x,-view.y)
    ctx.lineJoin='round'
    for(const p of base)outline(p,'#d1ddeb','#fff',1.5)
    for(const [id,p] of drawn)outline(p,id===active?'#4338c9':'#7169ed','#f6f7ff',1.45)
    if(active!=null)outline(base[active],'#4f44de15','#373096',1.8)
    if($('boundary').checked){
      const ring=pathOf([circle(site,km,proj.forward)])
      outline(ring,null,'#ffffffcc',3.8)
      ctx.setLineDash([6/view.k,4/view.k])
      outline(ring,null,'#372ba6',2)
    }
    ctx.restore()
    const [x,y]=pixel(proj.forward(site))
    ctx.textAlign='center';ctx.textBaseline='middle'
    const size=clamp(11*Math.sqrt(width/900)*Math.pow(view.k/baseScale,.23),9,15)
    ctx.font='600 '+size+'px -apple-system, BlinkMacSystemFont, Arial, sans-serif'
    const boxes=[[x-14,y-33,x+14,y+6]]
    if($('labels').checked){
      for(const f of meta.features){
        const [a,b]=pixel(f.label)
        if(a<6||b<6||a>width-6||b>height-6)continue
        const text=meta.builtin?f.code:f.name.slice(0,22)
        const half=ctx.measureText(text).width/2+4
        if(boxes.some(([l,t,r,v])=>a+half>l&&a-half<r&&b+size>t&&b-size<v))continue
        boxes.push([a-half,b-5,a+half,b+5])
        ctx.save();ctx.resetTransform()
        const covered=area&&ctx.isPointInPath(area,...f.label)
        ctx.restore()
        ctx.fillStyle=covered?'white':'#566983'
        ctx.fillText(text,a,b)
      }
    }
    ctx.save()
    ctx.translate(x,y)
    ctx.shadowBlur=7;ctx.shadowColor='#24215a60';ctx.shadowOffsetY=3
    ctx.beginPath()
    ctx.moveTo(0,1);ctx.bezierCurveTo(-4,-5,-13,-14,-13,-21);ctx.arc(0,-21,13,Math.PI,Math.PI*2)
    ctx.bezierCurveTo(13,-14,4,-5,0,1)
    ctx.fillStyle='#241b75';ctx.fill();ctx.shadowBlur=0;ctx.shadowOffsetY=0
    ctx.strokeStyle='white';ctx.lineWidth=2.5;ctx.stroke()
    ctx.beginPath();ctx.arc(0,-21,4.5,0,Math.PI*2);ctx.fillStyle='white';ctx.fill()
    ctx.restore()
    const max=85/view.k/unit
    const step=10**Math.floor(Math.log10(max))
    const length=step*[5,2,1].find(n=>n*step<=max)
    $('scale').style.width=length*unit*view.k+'px'
    $('scale').textContent='≈ '+Number(length.toPrecision(2))+' '+label
  }
  function resize(){
    width=canvas.clientWidth;height=canvas.clientHeight;ratio=devicePixelRatio
    canvas.width=width*ratio;canvas.height=height*ratio
    if(meta){
      const next=framing(meta.box,width<600?26:80).k
      view.k*=next/baseScale;baseScale=next
      paint()
    }
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  function hide(){onHover(null);$('tip').hidden=true}
  function hover(p){
    const [x,y]=world(p)
    ctx.save();ctx.resetTransform()
    const id=base.findIndex(shape=>ctx.isPointInPath(shape,x,y,'evenodd'))
    ctx.restore()
    if(id<0)return hide()
    const tip=$('tip')
    tip.textContent=onHover(id)
    tip.hidden=false
    tip.style.left=clamp(p[0]+12,5,width-tip.offsetWidth-5)+'px'
    tip.style.top=clamp(p[1]-48,5,height-tip.offsetHeight-5)+'px'
  }
  function move(p,done){
    const coords=proj.inverse(world(p))
    if(!coords.every(Number.isFinite))return
    onMove(coords,done)
  }
  const pinch=()=>{
    const [[x,y],[a,b]]=[...pointers.values()]
    return {dist:Math.hypot(x-a,y-b),mid:[(x+a)/2,(y+b)/2]}
  }
  canvas.onpointerdown=e=>{
    if(!meta||e.button!==0)return
    canvas.setPointerCapture(e.pointerId)
    const pos=point(e)
    pointers.set(e.pointerId,pos)
    hide()
    if(pointers.size>1){drag={pinch:pinch()};return}
    const [x,y]=pixel(proj.forward(site))
    drag={pos,view:{...view},marker:Math.hypot(x-pos[0],y-17-pos[1])<23}
  }
  canvas.onpointermove=e=>{
    if(!meta)return
    const p=point(e)
    if(!pointers.has(e.pointerId)){
      if(e.pointerType!=='touch'&&!drag)hover(p)
      return
    }
    pointers.set(e.pointerId,p)
    if(!drag)return
    if(drag.pinch){
      const now=pinch()
      if(drag.pinch.dist&&now.dist)zoom(now.dist/drag.pinch.dist,now.mid)
      drag.pinch=now
      return
    }
    const dx=p[0]-drag.pos[0],dy=p[1]-drag.pos[1]
    if(!drag.moved&&Math.hypot(dx,dy)<4)return
    drag.moved=true
    canvas.style.cursor='grabbing'
    if(drag.marker)return move([p[0],p[1]+17],false)
    view={...drag.view,x:drag.view.x-dx/drag.view.k,y:drag.view.y+dy/drag.view.k}
    paint()
  }
  canvas.onpointerup=canvas.onpointercancel=e=>{
    pointers.delete(e.pointerId)
    canvas.style.cursor=''
    if(e.type==='pointerup'&&drag&&!drag.pinch&&!drag.moved&&!drag.marker)move(point(e),true)
    drag=null
  }
  canvas.onpointerleave=hide
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();hide();zoom(Math.exp(-clamp(e.deltaY,-200,200)*.0025),point(e))
  },{passive:false})
  canvas.onkeydown=e=>{
    if(!site)return
    const dir={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
    if(dir){e.preventDefault();move(pixel(proj.forward(site)).map((v,i)=>v+dir[i]*(e.shiftKey?32:6)),true)}
    if(e.key==='+'||e.key==='=')zoom(1.5)
    if(e.key==='-')zoom(1/1.5)
  }
  $('fit').onclick=()=>meta&&fit()
  $('focus').onclick=()=>site&&fit(extent([{type:'Polygon',coordinates:[circle(site,km,proj.forward)]}]))
  $('plus').onclick=()=>zoom(1.5)
  $('minus').onclick=()=>zoom(1/1.5)
  $('boundary').onchange=$('labels').onchange=paint
  return {
    update(data,result,model){
      if(data){
        meta=data;proj=projection(meta.origin);base=meta.features.map(f=>path(f.geometry))
        active=null
        view=framing(meta.box,width<600?26:80);baseScale=view.k
      }
      drawn=result.results.map(f=>[f.id,path(f.geometry)])
      area=pathOf([result.ring])
      this.preview(model)
    },
    preview(model){
      if(!meta)return
      ;({unit,km,site,label}=model)
      paint()
    },
    highlight(id){if(active!==id){active=id;paint()}},
    focus(id){fit(extent([meta.features[id].geometry]))},
    fit(){if(meta)fit()},
    reveal(coords){
      const [a,b]=pixel(proj.forward(coords))
      if(a<32||a>width-32||b<48||b>height-42){
        const [x,y]=proj.forward(coords)
        view.x=x;view.y=y;paint()
      }
    }
  }
}
