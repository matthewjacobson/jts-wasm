// Dense WKT stress check. Compare every binary64 ordinate (including -0)
// against an independent conversion by the host, in bounded batches.
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const {init}=await import(process.argv.includes('--compare-standard')?'../../target/native/index.js':'jts-wasm')
import {decimalBatches} from './decimal-tokens.mjs'

const {read,jts}=await init()
const standard=process.argv.includes('--compare-standard')?await (await import('../../target/stock-standard/index.js')).init():null
const corrected=standard?await (await import('../../target/standard/index.js')).init():null
const examples=[]
let different=0
const reader=new jts.io.WKTReader()
let checked=0,batch=0
for(const tokens of decimalBatches()){
  const pairs=[]
  for (let i=0;i<tokens.length;i+=2) pairs.push(tokens[i]+' '+tokens[i+1])
  const wkt='LINESTRING ('+pairs.join(',')+')'
  const xy=(batch++%2?read(wkt):reader.read(wkt)).toFloat64Array()
  assert.equal(xy.length,tokens.length)
  tokens.forEach((token,i)=>assert.equal(xy[i],Number(token),token))
  if(standard){
    assert.deepEqual(corrected.read(wkt).toFloat64Array(),xy)
    const values=standard.read(wkt).toFloat64Array()
    assert.equal(values.length,xy.length)
    for(let i=0;i<xy.length;i++)if(!Object.is(values[i],xy[i])){
      different++
      if(examples.length<5)examples.push({token:tokens[i],host:xy[i],standard:values[i]})
    }
  }
  checked+=xy.length
}
console.log(checked,'decimal ordinates matched Number conversion')
if(standard){
  console.log(different,'differences with unmodified JTS on TeaVM')
  writeFileSync('target/standard-decimal.json',JSON.stringify({checked,different,examples},null,2)+'\n')
}
