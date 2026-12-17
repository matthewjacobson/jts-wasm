import {writeFileSync} from 'node:fs'
import {save} from '../../tools/reference/package.mjs'
import {audit} from './audit.mjs'

export function writeReport(out,report) {
  const {counts,runs,maps,dependencies,parcels,bundles} = report
  report.audit = audit(['examples/migration/jsts.js','examples/migration/workloads.js'])
  const {modules,geometryPatches,imports} = report.audit
  save(out+'/report.json',report)
  const text = [
    '# JSTS migration comparison','',
    `JSTS ${dependencies.jsts} and jts-wasm ${report.package.packageVersion} on ${parcels} parcels. Stock JTS ${report.package.version} supplies the reference.`,
    '',`Each run covers ${counts.analyze} searches, ${counts.cleanup} cleanups and ${counts.edit} edits. Times are milliseconds per batch after one warmup. Gap is the largest interval sampled on the page during any timed batch. RSS is Chromium renderer MiB before engine load, after indexing and after the timed batches.`,'',
    '| Browser | Engine | Mode | JVM passes | Load | Index | Search | Cleanup | Edit | Gap | RSS |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|'
  ]
  for (const row of runs) {
    const {browser,engine,mode,passed,loadMs,indexMs,analyze,cleanup,edit,maxGap,rssMiB} = row
    const values = [browser,engine,mode,Object.values(passed).reduce((a,b)=>a+b),loadMs,indexMs,
      analyze,cleanup,edit,maxGap,rssMiB.before ? Object.values(rssMiB).join(' / ') : '—']
    text.push('| '+values.join(' | ')+' |')
  }
  text.push('',`Gzipped esbuild adapter and engine assets total ${bundles.jsts} bytes for JSTS and ${bundles.wasm} bytes for jts-wasm. Map and fixture assets are excluded.`,
    '',`${modules.pathMatches} of ${modules.total} capitalized JSTS modules have matching generated type paths. ${geometryPatches.total-geometryPatches.unmatched.length} of ${geometryPatches.total} Geometry prototype patches have matching instance names. These checks omit signatures and semantics.`,
    '', '| JSTS module | Suggested migration |','|---|---|')
  for (const i of imports) text.push('| '+i.specifier.split('/').pop()+' | '+i.action+' |')
  text.push('',`Map integrations checked for ${maps.length} engines. See report.json for versions, raw timings, individual discrepancies and possible call sites.`)
  if (report.turf) {
    const t = report.turf
    text.push('', '## Turf buffer in Chromium','',
      `Unmodified @turf/buffer ${t.buffer} with @turf/jsts ${t.jsts} or the example replacement. ${t.differences.length} end-to-end differences across ${2*t.rows[0].inputs} buffers. The JVM check uses the actual projected inputs, including collapsed shapes.`,
      '', '| Backend | JVM differences | +5 m outputs | −2 m outputs | Median batch ms | Gzip bytes |',
      '|---|---:|---:|---:|---:|---:|')
    t.rows.forEach(({name,jvmDifferences,samples},i)=>{
      const ms = samples.slice().sort((a,b)=>a-b)[Math.floor(samples.length/2)]
      text.push('| '+[name,jvmDifferences.length,...t.counts[i],ms.toFixed(1),t.sizes[name]].join(' | ')+' |')
    })
  }
  writeFileSync(out+'/summary.md',text.join('\n')+'\n')
}
