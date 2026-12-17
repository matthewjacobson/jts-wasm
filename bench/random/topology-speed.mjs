import {benchmark} from './engine-benchmark.mjs'
import {modes} from './topology-cases.mjs'

const builds=Object.entries(modes).map(([name,opts])=>['.',name,opts])
const adaptive=process.argv.includes('--adaptive')
if(adaptive) builds.push(['.','adaptive',modes.all])
await benchmark('topology',builds,
  ['random/topology-cases.mjs','random/topology-checks.mjs'],adaptive?'adaptive':'topology')
