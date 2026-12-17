// Offline inspection of the saved solutions. No Wasm or network needed.
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {boundary} from './boundary-oracle.mjs'
import {seeds} from './cell-cases.mjs'

const read=k=>JSON.parse(readFileSync('results/cell/'+k+'.json'))
const solutions=read('witnesses'),trace=read('trace').trace
const entries=seeds.map(seed=>{
  const {shapes,selected}=fixture('parity','tenths',seed)
  const {edges,contacts}=boundary(shapes,[0],selected)
  const solution=solutions.find(v=>v.seed===seed)
  const xy=p=>[p.x,p.y]
  const raw=edges.map(([p,q])=>[xy(p),xy(q)])
  const grid=solution?.grid
  const projected=grid?.flatMap(r=>r.map((p,i)=>[p,r[(i+1)%r.length]]))
  const focus=[]
  if(grid){
    const dist=([x,y],[[a,b],[c,d]])=>{
      const dx=c-a,dy=d-b,t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy)))
      return Math.hypot(x-a-t*dx,y-b-t*dy)
    }
    const ranked=(a,b)=>a.map(([p])=>({p,d:Math.min(...b.map(e=>dist(p,e)))}))
    for(const {p} of [...ranked(raw,projected),...ranked(projected,raw)].sort((u,v)=>v.d-u.d)){
      if(focus.every(([x,y])=>Math.hypot(x-p[0],y-p[1])>5))focus.push(p)
      if(focus.length>=8)break
    }
  }else focus.push([96.5,101.5])
  return {seed,raw,projected,focus,contacts:contacts.map(c=>xy(c.p)),area:trace[seed].tenths}
})
function viewer(data){
  const by=id=>document.getElementById(id)
  const svg=by('chart'),picker=by('seed'),range=by('zoom')
  let item,cx,cy,spot
  for(const [k,r] of data.entries())picker.add(new Option((k+1)+' / 50   ·   '+r.seed+(r.projected?'':'   ·   obstruction'),k))
  const span=()=>240/2**Number(range.value)
  function draw(){
    const w=span(),x0=cx-w/2,y0=cy-w/2
    const sx=x=>800*(x-x0)/w,sy=y=>800-800*(y-y0)/w
    const pt=([x,y])=>sx(x)+' '+sy(y)
    let s=''
    const spacing=w>100?10:w>36?5:1
    for(let x=Math.ceil(x0/spacing)*spacing;x<=x0+w;x+=spacing)
      s+='<path d="M'+sx(x)+' 0v800" stroke="#dde4e6"/><text x="'+(sx(x)+3)+'" y="793">'+x+'</text>'
    for(let y=Math.ceil(y0/spacing)*spacing;y<=y0+w;y+=spacing)
      s+='<path d="M0 '+sy(y)+'h800" stroke="#dde4e6"/><text x="4" y="'+(sy(y)-4)+'">'+y+'</text>'
    function render(lines,color,dash){
      for(const [a,b] of lines){
        s+='<path d="M'+pt(a)+'L'+pt(b)+'" stroke="'+color+'" stroke-width="2.6" '+dash+'/>'
        if(w<45)s+='<circle cx="'+sx(a[0])+'" cy="'+sy(a[1])+'" r="4" fill="'+color+'"/>'
      }
    }
    if(item.projected&&by('output').checked)render(item.projected,'#107569','')
    if(by('input').checked)render(item.raw,'#c54c19',item.projected?'stroke-dasharray="6 3"':'')
    if(by('input').checked)for(const [x,y] of item.contacts)
      s+='<circle cx="'+sx(x)+'" cy="'+sy(y)+'" r="7" stroke="#6128a1" stroke-width="2" fill="none"/>'
    if(!item.projected){
      for(const x of [96,97])for(const y of [101,102])
        s+='<circle cx="'+sx(x)+'" cy="'+sy(y)+'" r="10" fill="#107569" opacity=".4"/>'
    }
    svg.innerHTML=s
    by('spacing').textContent=spacing+' cell'+(spacing===1?'':'s')+' per grid interval'
  }
  function focus(){
    ;[cx,cy]=item.focus[spot]
    range.value=item.projected?4.7:5.95
    by('focus').textContent='Inspect region '+(spot+1)+' / '+item.focus.length
    draw()
  }
  function change(){
    item=data[picker.selectedIndex]
    spot=0
    by('output').disabled=!item.projected
    by('output').checked=by('input').checked=true
    by('status').textContent=item.projected?'Certified · '+item.focus.length+' regions':'No feasible assignment'
    by('detail').textContent=item.projected?'Both grid offsets passed exact checks. Absolute area error on the tenths grid changed from '+item.area.before.error.toFixed(2)+' to '+item.area.after.error.toFixed(2)+' square cells.':'Two disjoint triangles need six distinct vertices. Only the four shaded grid corners and one possible extra position for the shared junction are available. No projected result is shown.'
    focus()
  }
  picker.onchange=change
  by('next').onclick=()=>{picker.selectedIndex=(picker.selectedIndex+1)%data.length;change()}
  by('focus').onclick=()=>{spot=(spot+1)%item.focus.length;focus()}
  by('fit').onclick=()=>{
    const coords=item.raw.map(e=>e[0])
    const mid=k=>(Math.min(...coords.map(p=>p[k]))+Math.max(...coords.map(p=>p[k])))/2
    cx=mid(0);cy=mid(1);range.value=0;draw()
  }
  range.oninput=by('input').onchange=by('output').onchange=draw
  svg.onclick=e=>{
    const r=svg.getBoundingClientRect()
    cx+=((e.clientX-r.left)/r.width-0.5)*span()
    cy-=((e.clientY-r.top)/r.height-0.5)*span()
    draw()
  }
  change()
}
writeFileSync('target/cell-view.html',`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Clipped XOR · one-cell projection</title>
<style>
*{box-sizing:border-box}body{margin:auto;padding:4vw;max-width:1250px;background:#f5f7f8;color:#192e3a;font:16px/1.45 system-ui}
main{display:grid;grid-template-columns:minmax(270px,320px) 1fr;gap:4vw}h1{font-size:32px;letter-spacing:-1px;line-height:1.1;margin:12px 0 22px}
strong,small{color:#12695d}select,button{font:inherit;color:inherit;border:1px solid #b9c8ce;border-radius:6px;background:white;padding:7px}button{cursor:pointer}
button:hover{background:#e5f1ee}select{width:100%;margin:6px 0}label{display:block;margin:8px 0}input[type=range]{width:100%;accent-color:#107569}
svg{width:100%;display:block;background:white;cursor:crosshair;box-shadow:0 2px 12px #15304416}text{fill:#57717b;font:14px system-ui}
p{margin:14px 0}aside{align-self:center}#spacing{color:#486574;font-size:14px} @media(max-width:760px){main{grid-template-columns:1fr}body{padding:16px}}
</style>
<main><aside><small>JTS · FIXED GRID</small><h1>Clipped XOR</h1>
<label>Quartet seed<select id="seed"></select></label><button id="next">Next quartet</button>
<p><strong id="status"></strong></p><p id="detail"></p>
<label style="color:#b23e11"><input id="input" type="checkbox"> Original boundary · dashed</label>
<label style="color:#107569"><input id="output" type="checkbox"> Projected boundary · solid</label>
<span style="color:#6128a1">○ Original point contact</span>
<p><button id="fit">Fit all</button> <button id="focus"></button></p>
<label>Zoom<input type="range" id="zoom" min="0" max="17" step="0.01"></label>
<p>Click the plot to center the view. Coordinates are local grid indices. The drawing uses floating-point coordinates. The checks use rational arithmetic.</p>
</aside><section><svg id="chart" viewBox="0 0 800 800" aria-label="Overlay boundaries on a local grid"></svg><p id="spacing"></p></section></main>
<script>(${viewer})(${JSON.stringify(entries)})</script></html>`)
