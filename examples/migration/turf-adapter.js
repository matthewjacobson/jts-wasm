// Scoped to @turf/buffer. esbuild aliases its @turf/jsts import to this module.
import {load} from './wasm.js'
const api = await load()

class GeoJSONReader {
  read(geometry) { return api.read(geometry) }
}
class GeoJSONWriter {
  write(geometry) { return api.write(geometry) }
}
const BufferOp = {
  bufferOp(geometry, distance, steps) { return geometry.buffer(distance, steps) }
}
export default {BufferOp, GeoJSONReader, GeoJSONWriter}
