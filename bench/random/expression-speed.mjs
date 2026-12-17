import {benchmark} from './engine-benchmark.mjs'
import {modes} from './topology-cases.mjs'
const fixtures=['restore','majority','cut','parity','five','six'].flatMap(name=>
  ['float','tenths'].map(frame=>[name,frame]))
fixtures.push(['cut','geographic'],['six','geographic'],['restore','integer'],['six','integer'],['six','fine'],['cut','offset'])
const study=['placement','range','output','quality','predict','conflict','early','complex-budget','complex','refine','policy','coarse','prune','fine','cell','xor'].find(k=>process.argv.includes('--'+k))??'expressions'
const projection=[['parity','tenths'],['parity','tenths',128,41000000,'tenths-128'],
  ['parity','offset',128,41000000],['parity','fine',128,41000000],['cut','tenths'],['parity','float']]
if(study==='early'||study==='conflict'){
  const nested=[65300000,65300002,65300004,65300006]
  const hard=[68300088,68300292,68300478,68300720]
  projection.splice(0,projection.length,
    ['six','tenths',48,71000000,'routine-strict'],
    ['six','tenths',48,71000000,'routine',[3,3]],
    ['nested','tenths',4,nested,'nested',[3,3]],
    ['nested','offset',4,nested,'offset',[3,3]],
    ['nested','tenths',32,68300000,'sample',[3,3]],
    ...[3,6,10].map(n=>['nested','tenths',4,hard,'deep'+n,[n,n]]))
}
if(study==='placement'){
  const options={prefer:3,max:10,tolerance:1e-7,scoring:'output'},pair=[options,options]
  projection.splice(0,projection.length,
    ['six','offset',48,71000000,'routine',pair],
    ['nested','extreme',32,102300000,'extreme',pair],
    ['nested','extreme',1,[120001578],'ninth',pair],
    ...['extreme','minusTrillion'].map(frame=>['nested',frame,2,[120001874,120002048],'recovered-'+frame,pair]),
    ['weave','doubleTrillion',2,[126101006,126101686],'blocked-double',pair],
    ...['extreme','minusTrillion'].map(frame=>['weave',frame,1,[126101686],'blocked-'+frame,pair]))
}
if(study==='range'){
  const {readFileSync}=await import('node:fs')
  const limits=JSON.parse(readFileSync('results/output/limits.json'))
  const options={prefer:3,max:10,tolerance:1e-7,scoring:'output'},pair=[options,options]
  projection.splice(0,projection.length,
    ['six','offset',48,71000000,'routine',pair],
    ['nested','tenths',32,68300000,'local',pair],
    ['nested','extreme',32,102300000,'extreme',pair],
    ['weave','minusTrillion',32,114400000,'negative',pair],
    ['nested','extreme',1,[120001578],'ninth',pair],
    ['nested','extreme',2,[120001874,120002048],'unresolved',pair],
    ...['nested','weave'].flatMap(name=>{
      const seeds=limits.filter(x=>x.name===name).map(x=>x.seed)
      return [[name,'extreme',seeds.length,seeds,name+'-six',[6,6]],
        [name,'extreme',seeds.length,seeds,name+'-recovery',pair]]
    }))
}
if(study==='output'){
  const {readFileSync}=await import('node:fs')
  const {cases}=JSON.parse(readFileSync('results/quality/offset.json'))
  const grid={prefer:3,max:10,tolerance:1e-7},pair=[grid,{...grid,scoring:'output'}]
  const hard=[68300088,68300292,68300478,68300720]
  projection.splice(0,projection.length,
    ['six','offset',48,71000000,'routine',pair],
    ['nested','offset',32,68300000,'default',[grid,grid]],
    ['nested','tenths',32,68300000,'local',pair],
    ['nested','offset',32,68300000,'offset',pair],
    ['nested','far',32,68300000,'far',pair],
    ['nested','extreme',32,102300000,'extreme',pair],
    ['nested','extreme',32,102300000,'extreme-six',pair.map(p=>({...p,max:6}))],
    ['nested','farFine',32,102300000,'farFine',pair],
    ['nested','offset',4,hard,'deep',pair],
    ['nested','offset',4,hard,'full',[10,{max:10,scoring:'output'}]],
    ...['nested','weave','islands'].map(name=>{
      const seeds=cases.filter(r=>r.name===name).map(r=>r.seed)
      return [name,'offset',seeds.length,seeds,name+'-regressions',pair]
    }))
}
if(study==='quality'){
  const {widerFixtures}=await import('./predict-fixtures.mjs')
  const hard=[68300088,68300292,68300478,68300720]
  const fine=[65300014,65300052,65300068,65300106,65300110,65300120,65300142,65300154]
  const predicted={prefer:3,max:10},selective={...predicted,tolerance:1e-7}
  const pair=[predicted,selective],full=[10,selective]
  projection.splice(0,projection.length,
    ['six','tenths',48,71000000,'routine-strict'],
    ['six','tenths',48,71000000,'routine',pair],
    ['nested','tenths',32,68300000,'unchanged',[predicted,predicted]],
    ['nested','tenths',32,68300000,'sample',pair],
    ['nested','tenths',32,68300000,'sample-full',full],
    ['nested','offset',32,68300000,'offset',pair],
    ['nested','fine',8,fine,'fine',pair],
    ['nested','fine',8,fine,'fine-full',full],
    ...widerFixtures(pair),
    ...widerFixtures(full).map(f=>{f[4]+='-full';return f}),
    ['nested','tenths',4,hard,'deep',pair],
    ['nested','tenths',4,hard,'deep-full',full])
}
if(study==='predict'){
  const {widerFixtures}=await import('./predict-fixtures.mjs')
  const hard=[68300088,68300292,68300478,68300720]
  const staged=n=>[{retry:n,max:10},{prefer:n,max:10}]
  projection.splice(0,projection.length,
    ['six','tenths',48,71000000,'routine-strict'],
    ['six','tenths',48,71000000,'routine-default',[3,3]],
    ['six','tenths',48,71000000,'routine',staged(3)],
    ['nested','tenths',32,68300000,'sample',staged(3)],
    ['nested','offset',32,68300000,'offset',staged(3)],
    ...widerFixtures(staged(3)),
    ['nested','tenths',4,hard,'deep-default',[3,3]],
    ['nested','tenths',4,hard,'deep3',staged(3)],
    ['nested','tenths',4,hard,'deep6',staged(6)],
    ['nested','tenths',4,hard,'deep10',[10,{prefer:3,max:10}]])
}
if(study==='complex-budget'){
  const hard=[68300088,68300292,68300478,68300720]
  projection.splice(0,projection.length,
    ['nested','tenths',4,hard,'deep-3-6',[3,6]],
    ['nested','tenths',4,hard,'deep-6-10',[6,10]])
}
if(study==='complex'){
  // Same inputs and API on both builds. Time ordinary strict and
  // adaptive selections separately from projections known to retry.
  const windows=[65200000,65200030,65200036,65200050]
  const nested=[65300000,65300002,65300004,65300006]
  const islands=[65500008,65500010,65500024,65500030]
  projection.splice(0,projection.length,
    ['six','tenths',48,71000000,'six-strict'],
    ['six','tenths',48,71000000,'six-adaptive',[3,3]],
    ['voids','tenths',48,71100000,'holes-strict'],
    ['voids','tenths',48,71100000,'holes-adaptive',[3,3]],
    ['windows','tenths',4,windows,'windows',[3,3]],
    ['nested','tenths',4,nested,'nested',[3,3]],
    ['nested','offset',4,nested,'nested-offset',[3,3]],
    ['islands','tenths',4,islands,'islands',[3,3]],
    ['islands','fine',4,islands,'islands-fine',[3,3]])
}
if(study==='refine'||study==='policy'){
  const hard=[46304038,46306186,46326912,58333668,56335160,40306516]
  const attempts=study==='policy'?[null,3]:undefined
  projection.splice(0,projection.length,
    ['parity','tenths',128,41000000,'routine',attempts],
    ['parity','tenths',6,hard,'hard',attempts],
    ['parity','offset',6,hard,'offset',attempts])
  if(attempts)projection.push(['parity','tenths',6,hard,'one-three',[1,3]],
    ['parity','tenths',6,hard,'three-six',[3,6]])
}
if(study==='fine'||study==='prune'){
  // Repeat both hard cases to keep each batch above timer resolution.
  const seeds=Array(4).fill([48309228,48331226]).flat()
  projection.splice(0,projection.length,['parity','fine',128,41000000],
    ['parity','fine',seeds.length,seeds,'witnesses'],
    ['parity','tenths',128,41000000],['cut','fine',64,41000000])
}
if(study==='prune'){
  const {seeds}=await import('./cell-cases.mjs')
  projection.push(['parity','tenths',seeds.length,seeds,'archived-tenths'])
  for(const seed of [48309228,48331226])
    projection.push(['parity','fine',8,Array(8).fill(seed),String(seed)])
}
if(study==='coarse'){
  const seeds=[46304038,46306186,46315770,46326912]
  // The earlier offset case for 46306186 throws. Keep that failure in
  // the correctness suite and time only identical successful inputs.
  const paired=seeds.filter(s=>s!==46306186)
  projection.splice(0,projection.length,['parity','tenths',128,41000000],
    ['parity','fine',128,41000000],['parity','tenths',4,seeds,'quartets'],
    ['parity','offset',3,paired,'offset-three'],['parity','tenths',3,paired,'local-three'],
    ['parity','tenths',3,[46304038,46306186,46326912],'blocked'])
}
if(study==='cell'){
  const {seeds}=await import('./cell-cases.mjs')
  projection.splice(0,1,['parity','tenths',seeds.length,seeds,'archived-tenths'],
    ['parity','offset',seeds.length,seeds,'archived-offset'])
}
const configs=['policy','complex-budget'].includes(study)?[['.','first',modes.all],['.','second',modes.all]]:
  [['target/projection-'+study,'previous',modes.all],[study==='range'?'target/projection-placement':'.','current',modes.all]]
await benchmark('expression',configs,
  ['random/topology-cases.mjs','random/restore-cases.mjs','random/routine-families.mjs','random/expression-cases.mjs'],
  study,study==='expressions'?fixtures:projection)
