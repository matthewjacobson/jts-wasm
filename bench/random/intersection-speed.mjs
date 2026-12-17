import {benchmark} from './engine-benchmark.mjs'
const base=process.env.JTS_BASELINE
if (!base) throw Error('Set JTS_BASELINE to an unpacked 0.14.0 package')
await benchmark('intersection',[[base,'baseline',{}],['.','stock',{}],
  ['.','orientation',{robustOrientation:true}],['.','construction',{robustIntersection:true}],
  ['.','both',{robustOrientation:true,robustIntersection:true}]],['random/intersection-cases.mjs'])
