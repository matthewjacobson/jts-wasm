import {benchmark} from './engine-benchmark.mjs'
import {modes} from './topology-cases.mjs'
await benchmark('preserve',[['.','robust',modes.all],['.','sources',modes.all]],
  ['random/topology-cases.mjs','random/topology-checks.mjs','random/preserve-workload.mjs','random/preserve-corridors.mjs'])
