import {benchmark} from './engine-benchmark.mjs'
const base=process.env.JTS_BASELINE
if (!base) throw Error('Set JTS_BASELINE to an unpacked 0.15.0 package')
await benchmark('grid',[[base,'baseline',{}],['.','stock',{}],['.','grid',{robustGrid:true}],
  ['.','combined',{robustGrid:true,robustOrientation:true,robustIntersection:true}]])
