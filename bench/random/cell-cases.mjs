import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

// These are the 50 unresolved inputs of the clipped XOR study. Each
// quartet was flagged on both coarse grids, never on the finer grid.
const reports=['final','fresh','confirm','holdout'].map(k=>
  JSON.parse(readFileSync(new URL('../../results/xor/'+k+'.json',import.meta.url))))
const rows=reports.flatMap(h=>h.remaining.filter(c=>c.name==='parity'))
export const seeds=rows.filter(c=>c.frame==='tenths').map(c=>c.seed)
assert.equal(rows.length,100)
assert.equal(new Set(seeds).size,50)
assert.deepEqual(seeds,rows.filter(c=>c.frame==='offset').map(c=>c.seed))
