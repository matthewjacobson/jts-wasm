export function engineOptions({robustOrientation,robustArea,robustIntersection,robustGrid}) {
  return {robustOrientation,robustArea,robustIntersection,robustGrid}
}

// Use private scratch coordinates only for dense, plain XY polygon shells.
// WKB with flags, holes, other dimensions or invalid lengths goes through
// the regular reader. Respect subviews and either byte order.
const empty = new Float64Array()
const nativeLittleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0]===1
function denseShell(input,scratch,side) {
  if (!(input instanceof Uint8Array || input instanceof Int8Array) ||
      input.byteLength < 13 + 256*16 || input.byteLength > 13 + 16384*16) return null
  const view = new DataView(input.buffer,input.byteOffset,input.byteLength)
  const order = view.getUint8(0)
  const little = order===1
  if (order>1 || view.getUint32(1,little)!==3 || view.getUint32(5,little)!==1 ||
      13 + view.getUint32(9,little)*16!==view.byteLength) return null
  const n = (view.byteLength-13)/8
  if (scratch[side].length<n) scratch[side]=new Float64Array(n)
  const xy = scratch[side].subarray(0,n)
  if (little===nativeLittleEndian) {
    new Uint8Array(xy.buffer,0,n*8).set(new Uint8Array(view.buffer,view.byteOffset+13,n*8))
  } else {
    for (let i=0;i<n;i++) xy[i]=view.getFloat64(13+8*i,little)
  }
  return xy
}

export function taskExtension(api,geometry,overlayCodes) {
  const scratch = [empty,empty]
  return ({op,a,b,precisionScale,robustOverlay=false,format}) => {
    if (typeof robustOverlay!=='boolean' || (robustOverlay && !Object.hasOwn(overlayCodes,op)))
      throw TypeError('Expected boolean robustOverlay for a binary polygon overlay')
    if (robustOverlay) return api.robustOverlay(geometry(a),geometry(b),op,precisionScale)
    const overlay = format==='area' &&
      (op==='intersection' || op==='union' || op==='difference' || op==='symDifference')
    if (precisionScale===undefined && api.__overlayArea && (op==='area' || overlay)) {
      const x = denseShell(a,scratch,0)
      const y = overlay ? denseShell(b,scratch,1) : null
      if (x || y) {
        // TeaVM expects real Bridge objects. Pass the one non-scratch
        // operand, if present, without null placeholders or swapping sides.
        const other = overlay && !(x && y) ? [geometry(x ? b : a)] : []
        return api.__overlayArea(op,other,x ?? empty,y ?? empty)
      }
    }
  }
}
