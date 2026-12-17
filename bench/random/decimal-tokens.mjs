import {generator} from './cases.mjs'

// One million decimal ordinates, shared by the legacy and stock JTS builds.
export function* decimalBatches(){
  const rand=generator(750401)
  for (let batch=0;batch<500;batch++) {
    const tokens=[]
    for (let i=0;i<2000;i++) {
      const places=rand(19), unit=10n**BigInt(places)
      let digits
      switch (batch%5) {
        case 0: // straddle conversion of a large integer numerator
          digits=(1n<<BigInt(53+rand(10)))+BigInt(rand(1025)-512)
          break
        case 1: // adjacent mantissas on both sides of a power of two
          digits=(unit<<BigInt(rand(61-3*places)))+BigInt(rand(513)-256)
          break
        case 2: // both sides of the largest supported significand
          digits=9n*10n**18n+BigInt(rand(1025)-512)
          break
        case 3: // exact midpoints with even and odd neighbours
          tokens.push((rand(2)?'-':'')+String(2**51+rand(2**27))+(rand(2)?'.25':'.75'))
          continue
        default:
          digits=BigInt(rand(900000000))*10000000000n+BigInt(rand(1e10))
      }
      const value=(digits<0n?-digits:digits).toString().padStart(places+1,'0')
      const split=value.length-places
      tokens.push((rand(2)?'-':'')+value.slice(0,split)+'.'+value.slice(split))
    }
    yield tokens
  }
}
