// Render the same geometry as the default playground example.
import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync} from 'node:fs'
import {init} from 'jts-wasm'
import {calculate,preset} from '../../examples/playground/model.js'
import assert from 'node:assert/strict'

const logo=readFileSync('docs/assets/mark.svg','utf8')
const result=calculate(await init(),preset('parcels'))
const polygons=[...result.inputs,result.geometry].map(g=>g.coordinates[0].slice(0,-1)
  .map(([x,y])=>[x*23,385-y*23]))
const svg=`<svg viewBox="0 0 1280 640" xmlns="http://www.w3.org/2000/svg">
<defs>
  <pattern id="grid" width="46" height="46" patternUnits="userSpaceOnUse">
    <path d="M46 0H0V46" stroke="#315154" fill="none" stroke-width="1.2"/>
    <circle r="2" cx="23" cy="23" fill="#396866"/>
  </pattern>
  <pattern id="lines" width="13" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
    <rect width="13" height="13" fill="#8fe6c8"/>
    <path d="M0 0V13" stroke="#197864" stroke-width="4"/>
  </pattern>
</defs>
<rect width="1280" height="640" fill="#0b3035"/>
<rect x="644" width="636" height="640" fill="url(#grid)"/>
<g transform="translate(728 95)" stroke-width="4" stroke-linejoin="round">
  <polygon points="${polygons[0].join(' ')}" fill="#387eb1" fill-opacity=".42" stroke="#86c7ff"/>
  <polygon points="${polygons[1].join(' ')}" fill="#c58538" fill-opacity=".48" stroke="#ffc16b"/>
  <polygon points="${polygons[2].join(' ')}" fill="url(#lines)" stroke="#aeffdf"/>
  ${polygons.slice(0,2).flat().map(([x,y])=>`<circle cx="${x}" cy="${y}" r="7" fill="#f3fffb" stroke="#193e42"/>`).join('')}
  <text x="12" y="74" fill="#99d3ff" font-size="28">A</text>
  <text x="446" y="118" fill="#ffd08d" font-size="28">B</text>
  <text x="114" y="461" fill="#adebd6" font-size="24" font-family="monospace">a.intersection(b)</text>
</g>
<g transform="translate(80 96) scale(1.45)">${logo.replace('<svg ','<svg width="64" height="64" ')}</g>
<text x="76" y="334" fill="#fbfffa" font-weight="750" font-size="118" letter-spacing="-6">jts-wasm</text>
<text x="84" y="425" font-size="40" fill="#cbefe8">JTS geometry in JavaScript</text>
<text x="84" y="483" font-size="40" fill="#cbefe8">and TypeScript</text>
<text x="85" y="557" fill="#83d8b9" font-size="23" font-family="monospace">npm install jts-wasm</text>
</svg>`
const browser=await chromium.launch()
try{
  const page=await browser.newPage({viewport:{width:1280,height:640}})
  await page.setContent('<style>body{margin:0;font-family:Arial,sans-serif}</style>'+svg)
  const image=await page.screenshot()
  assert(image.length<1000000 && image.readUInt32BE(16)===1280 && image.readUInt32BE(20)===640)
  writeFileSync('docs/assets/preview.png',image)
} finally {await browser.close()}
