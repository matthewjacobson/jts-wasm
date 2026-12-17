// Summarize recorded macOS --footprint runs. The third field in each sample
// is the kernel's physical footprint. It is a different counter from RSS.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const root = process.argv[2] ?? 'results'
const mib = n=>n/1048576
function median(values) {
  const xs = values.toSorted((a,b)=>a-b)
  return (xs[(xs.length-1)>>1]+xs[xs.length>>1])/2
}
const trials = [
  ['16','16 workers','#7852aa'],
  ['8','8 workers','#007873'],
  ['shrink','16 → 8 after 32 cycles','#c14c19']
].map(([id,label,color])=>{
  const {runs:[run]} = JSON.parse(readFileSync(resolve(root,'life-long-'+id+'.json')))
  const {rss,samples} = run
  assert(rss.every(s=>s.length===3) && samples.length===run.cycles)
  const late = rss.filter(([ms])=>ms>=rss.at(-1)[0]/2)
  console.log(label,{
    cycles:run.cycles,
    workSeconds:samples.reduce((t,s)=>t+s.cycleMs,0)/1000,
    densePerSecond:Math.round(256000/median(samples.slice(1).map(s=>s.denseMs))),
    peakRSS:Math.round(mib(run.peakRSS)),
    peakFootprint:Math.round(mib(run.peakFootprint)),
    secondHalfFootprint:Math.round(mib(median(late.map(s=>s[2]))))
  })
  return {label,color,rss}
})
const width=820, left=92
const end=Math.ceil(Math.max(...trials.map(t=>t.rss.at(-1)[0]))/10000)*10
const x=ms=>left+width*ms/(end*1000)
function panel(top,field,label,step) {
  const y=n=>top+204-n*204/(3*step)
  return `<text x="${left}" y="${top-16}" font-weight="bold">${label} (MiB)</text>
  ${[0,1,2,3].map(i=>`<path d="M${left} ${y(i*step)}h${width}" stroke="#d6dde4"/>
    <text x="79" y="${y(i*step)+5}" text-anchor="end">${i*step}</text>`).join('')}
  ${trials.map(({rss,color},i)=>`<polyline points="${rss.map(s=>x(s[0]).toFixed(1)+','+y(mib(s[field])).toFixed(1)).join(' ')}"
    fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" ${i===2?'stroke-dasharray="6 4"':''}/>`).join('')}
  ${Array.from({length:end/10+1},(_,i)=>`<text x="${x(i*10000)}" y="${top+226}" text-anchor="middle">${i*10}</text>`).join('')}`
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="724" viewBox="0 0 960 724" role="img">
<title>Chromium renderer memory over 1,152 geometry workload cycles</title>
<desc>Sixteen workers use about 1,500 MiB of physical memory late in the run. Both eight-worker configurations settle near 850 MiB, with similar early peaks across all three runs.</desc>
<rect width="960" height="724" fill="#fff"/>
<g fill="#213043" font-family="system-ui,sans-serif" font-size="15">
<text x="42" y="39" font-size="23" font-weight="bold">Chromium renderer memory over 1,152 cycles</text>
${trials.map(({color,label},i)=>`<g transform="translate(${94+i*239} 74)">
<path d="M0 0h42" stroke="${color}" stroke-width="3" ${i===2?'stroke-dasharray="6 4"':''}/>
<text x="52" y="5">${label}</text></g>`).join('')}
${panel(130,2,'macOS physical footprint',600)}
${panel(424,1,'Resident set size',1000)}
<text x="502" y="685" text-anchor="middle">Elapsed seconds, including startup</text>
<text x="502" y="710" text-anchor="middle" fill="#4f6273" font-size="13">Same work in each run. Lines end when the workload finishes. Samples approximately 100 ms apart.</text>
</g></svg>\n`
writeFileSync('target/lifecycle.svg',svg)
