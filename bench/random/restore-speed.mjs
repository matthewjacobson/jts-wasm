import {readFileSync} from 'node:fs'
import {benchmark} from './engine-benchmark.mjs'
import {modes} from './topology-cases.mjs'
import {plan,ringsPlan} from './routine-families.mjs'

const gaps=process.argv.includes('--gaps')
const rings=gaps||process.argv.includes('--rings')
const pinch=process.argv.includes('--pinch')
const large=pinch&&process.argv.includes('--large')
const projection=pinch||process.argv.includes('--projection')
const variant=process.argv.find(v=>v.startsWith('--variant='))?.split('=')[1]??'combined'
if(!['combined','search','area'].includes(variant))throw Error('Unknown projection variant')
const current=projection&&variant!=='combined'?'target/projection-'+variant:'.'
const near=projection||process.argv.includes('--near')
const routine=rings||near||process.argv.includes('--routine')
const nodes=routine||process.argv.includes('--nodes')
const contacts=process.argv.includes('--contacts')
const rounding=process.argv.includes('--rounding')
const baseline=process.env.JTS_BASELINE??(gaps?'target/projection-gaps':rings?'target/projection-rings':pinch?'target/projection-pinch':projection?'target/projection-before':near?'target/nodes-near-before':routine?'target/nodes-routine-before':nodes?'target/nodes-previous':contacts?'target/contact-baseline':rounding?'target/restore-packed/package':'target/preserve-packed/package')
let fixtures=contacts?{misses:[['stars',357386],['translatedStars',357439]]}:undefined
if(nodes) fixtures={
  misses:[2308722,2320014,2333254,2313706,2323620,2323898,2311176].map(i=>['stars',i]),
  cap:[4112580,5103858].flatMap(i=>['stars','fixedStars','translatedStars'].map(f=>[f,i])),
  grid:[2300028,2306652,2311716,2318350,2337320,2338156,2318744,5106880].map(i=>['translatedStars',i])
}
// Disjoint from the holdout and smoke ranges. Use fresh seeds
// outside the timed section so both engines see the same source polygons.
if(routine) for(const [family,[start]] of Object.entries(plan)) {
  if(family!=='stars') fixtures[family]=Array.from({length:32},(_,i)=>[family,start+80000+2*i])
}
if(near) {
  for(const frame of ['fixed','translated'])
    fixtures['near_'+frame]=fixtures.nearCopies.map(([name,seed])=>[name,seed,frame])
  // Keep targeted repairs and difficult fallbacks separate from routine timing.
  fixtures.nearRepairs=[8700104,8702114,8702972,8709472].map(i=>['nearCopies',i,'translated'])
  fixtures.nearFallback=[8703522,8707028,8723530].map(i=>['nearCopies',i,'translated'])
}
if(projection){
  fixtures.thinGrid=fixtures.needles.map(([name,seed])=>[name,seed,'translated'])
  fixtures.unresolved=[8703522,8709304,8723530].map(i=>['nearCopies',i,'translated'])
  fixtures.selected=['parcels','needles','thinGrid','nearCopies','near_fixed','near_translated',
    'nearRepairs','nearFallback','unresolved','combs']
}
if(pinch) {
  const cases=['combined','confirmation'].flatMap(name=>
    JSON.parse(readFileSync('results/projection/'+name+'.json')).cases)
  fixtures.pinch=cases.filter(c=>c.after && c.calls===5).map(c=>[c.family,c.seed,c.frame])
  fixtures.selected.push('pinch')
  if(large){
    fixtures.selected=['nearCopies','near_fixed','near_translated','parcels','thinGrid']
    for(const key of fixtures.selected){
      const [family,start,frame]=fixtures[key][0]
      fixtures[key]=Array.from({length:1024},(_,i)=>[family,start+4000+2*i,frame??'ordinary'])
    }
  }
}
if(gaps) {
  const near=(frame,n=512)=>Array.from({length:n},(_,i)=>['nearCopies',19700000+2*i,frame])
  const witnesses=['recheck','development'].flatMap(name=>
    JSON.parse(readFileSync('results/gaps/'+name+'.json')).cases
      .filter(c=>c.before&&!c.after).map(({seed,frame})=>['nearCopies',seed,frame]))
  const repeat=cases=>Array.from({length:32},(_,i)=>cases[i%cases.length])
  fixtures={
    selected:['ordinary','fixed','translated','repairs','translatedGap','fixedGap','deepGap','nestedStar','islands','stars'],
    ordinary:near('ordinary'),fixed:near('fixed'),translated:near('translated'),
    repairs:repeat(witnesses),translatedGap:repeat([['nearCopies',18714614,'translated']]),
    fixedGap:repeat([['nearCopies',18726232,'fixed']]),
    deepGap:repeat([['nearCopies',22788490,'translated']]),
    nestedStar:repeat([['translatedStars',22118218]]),
    islands:Array.from({length:32},(_,i)=>['islands',19800000+2*i,'translated']),
    stars:Array.from({length:32},(_,i)=>['stars',19100000+2*i])
  }
} else if(rings) {
  // Prepared inputs from disjoint, untuned ranges. The original diamond
  // witness is reported separately, never mixed into the routine set.
  fixtures={selected:[]}
  function batch(label,family,frame='ordinary',count=32) {
    const start=ringsPlan[family==='translatedStars'?'stars':family][0]+90000
    fixtures[label]=Array.from({length:count},(_,i)=>[family,start+2*i,frame])
    fixtures.selected.push(label)
  }
  for(const family of ['diamonds','islands','courtyards','combs','stars']) batch(family,family)
  batch('diamondGrid','diamonds','fixed')
  batch('diamondOffset','diamonds','translated')
  batch('islandOffset','islands','translated')
  batch('starOffset','translatedStars')
  batch('parcels','parcels','ordinary',128)
  batch('nearCopies','nearCopies','translated',128)
  fixtures.witness=[['diamonds',14626302]]
  fixtures.selected.push('witness')
}
if(rounding) {
  if(JSON.parse(readFileSync(baseline+'/package.json')).version!=='0.19.0') throw Error('Expected 0.19.0')
  fixtures={misses:[],matched:[]}
  const history=JSON.parse(readFileSync('results/restore/restore.json'))
  for(const {families} of history.runs) for(const [family,row] of Object.entries(families))
    for(const seed of row.fallbackSeeds)
      fixtures[row.remaining.includes(seed)?'misses':'matched'].push([family,seed])
}
await benchmark('restore',[[baseline,'previous',modes.all],[current,'current',modes.all]],
  ['random/topology-cases.mjs','random/restore-cases.mjs','random/topology-checks.mjs','random/preserve-corridors.mjs','random/routine-families.mjs'],
  gaps?'gaps':rings?'rings':large?'pinch-large':pinch?'pinch':projection?'projection-'+variant:near?'near':routine?'routine':nodes?'nodes':contacts?'contacts':rounding?'rounding':'restore',fixtures)
