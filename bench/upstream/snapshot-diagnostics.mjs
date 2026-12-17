// Only recover from missing platform methods reached through XML readers.
// Do not classify an unresolved JTS method or unrelated failure as XML.
export function xmlBlockers(log){
  const errors=log.split(/^\[ERROR\] /m).slice(1)
  const methods=new Set()
  for(const block of errors){
    if(block.startsWith('Failed to execute goal '))break
    const match=block.match(/^Method ((?:javax\.xml\.|java\.io\.|java\.nio\.)\S+) was not found/)
    if(!match||!block.match(/\bat org\.locationtech\.jts\.io\.(gml2|kml)\./))return []
    methods.add(match[1])
  }
  return [...methods].sort()
}
