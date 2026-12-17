import { modulePath } from './profile.js'
import { strict as assert } from 'node:assert'

const { init } = await import(modulePath)
const api = await init()
const { read } = api
const square = read('POLYGON ((0 0, 4 0, 4 4, 0 4, 0 0))')
const point = read('POINT (2 2)')
assert.equal(square.area(), 16)
assert(square.intersects(point))
assert.equal(square.union(point).area(), 16)
assert.equal(square.intersection(point).write(), 'POINT (2 2)')
assert(square.buffer(1).area() > 16)
assert(read('POLYGON ((0 0, 4 4, 0 4, 4 0, 0 0))').fix().isValid())
assert.throws(() => read('bad input'))
assert.equal(read('POINT EMPTY').write(), 'POINT EMPTY')
assert(square.prepare().contains(point))
assert.deepEqual(api.createSTRtree([square, point]).query(read('POINT (0 0)')), new Int32Array([0]))
assert.equal(square.intersectionRobust(point).write(), point.write())
assert.deepEqual(api.validateCoverage([square]), [null])
console.log('Package smoke test passed')
