// Reachability starts at the generated entry points. Select classes before
// resolving producers, overloads and Javadocs, then compile a separate Wasm.
const common=['geom','io.WKBReader','io.WKBWriter','precision','algorithm.Orientation','operation.valid']
const analysis=['simplify','linearref','index','operation.distance','operation.buffer','operation.polygonize','triangulate']
export const matches=(owner,path)=>owner===path || owner.startsWith(path+'.')
export function selectProfile(args){
  const values=key=>args.filter(s=>s.startsWith(key+'=')).map(s=>s.slice(key.length+1))
  const profiles=values('--profile'),includes=values('--include')
  if(!profiles.length&&!includes.length)return {}
  const [profile]=profiles
  if(profiles.length!==1||!['standard','custom','core','analysis'].includes(profile)||
     !args.includes('--native')||(args.includes('--stock-graph')&&profile!=='standard')||args.includes('--baseline'))
    throw Error('Choose one native profile: standard, custom, core or analysis')
  const extra=includes.flatMap(s=>s.split(','))
  if((profile==='custom')!==!!extra.length||extra.some(s=>!/^[$\w]+(?:\.[$\w]+)*$/.test(s)))
    throw Error('Use --profile=custom with --include=simplify,linearref.LengthIndexedLine')
  const standard=profile==='standard'||profile==='custom'
  return {profile,standard,extra,namespaces:[...new Set([...common,...(profile==='analysis'?analysis:extra)])]}
}
