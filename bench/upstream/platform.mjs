import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {compilePlugins} from '../../tools/runtime-plugins.mjs'
import {readdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'

export const install=`
  // Exercise the runtime independently of JTS and its own element-copy loop.
  private static final class TaggedList extends java.util.ArrayList<Object> {
    final Object tag = new Object();
    int changes() { return modCount; }
  }
  @org.teavm.jso.JSExport public static boolean checkArrayListClone() {
    TaggedList source = new TaggedList();
    TaggedList empty = (TaggedList) source.clone();
    empty.add(null);
    if (!source.isEmpty() || empty.size() != 1) return false;
    Object element = new Object();
    source.add(element);
    source.add(null);
    TaggedList copy = (TaggedList) source.clone();
    if (copy == source || copy.tag != source.tag || copy.changes() != 0
        || copy.size() != 2 || copy.get(0) != element || copy.get(1) != null) return false;
    copy.set(0, null);
    source.set(1, element);
    return source.get(0) == element && copy.get(1) == null;
  }

  @org.teavm.jso.JSExport public static String decimalBits(String text) {
    try {
      double value=Double.parseDouble(text);
      return Long.toHexString(Double.doubleToLongBits(value));
    } catch (NumberFormatException invalid) {
      return "invalid";
    }
  }
  @org.teavm.jso.JSExport public static int resourceUse() {
    return TestResources.localeCalls+TestResources.worldCalls+TestResources.africaCalls;
  }
  @org.teavm.jso.JSExport public static void mountFixture(String name,String text) throws Exception {
    if (name.endsWith(".csv")) {
      TestResources.mountCsv(name, text);
      return;
    }
    try(java.io.FileOutputStream out=new java.io.FileOutputStream(name)){
      out.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }
  }
  @org.teavm.jso.JSFunctor public interface Tokenizer extends org.teavm.jso.JSObject { String parse(String xml); }
  @org.teavm.jso.JSExport public static void installXml(Tokenizer fn) { XmlInput.tokenize=fn::parse; }
`
export function compilePlatform(build,root){
  const src=resolve('bench/upstream/platform')
  const files=readdirSync(src,{recursive:true}).filter(f=>f.endsWith('.java')).map(f=>src+'/'+f)
  const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit'})
  compilePlugins(build,true)
  run('javac',['-d',root,'bench/upstream/XmlHost.java'])
  run('java',['-cp',root,'XmlHost',build])
  run('javac',['--release','8','-Xlint:-options','-d',build,...files])
}
export function setupPlatform(probe,root,core){
  assert.equal(probe.checkArrayListClone(),true,'ArrayList clone lost its subtype, fields or storage independence')
  // Exercise java.lang.Double directly, independent of the WKT tokenizer.
  // Keep these runtime assertions separate from the upstream JUnit counts.
  for(const [token,value] of [
    ['  2.88230376151711786d ',2.8823037615171176],['+1.0e-3F',0.001],
    ['-.0',-0],['1.',1],['1e309',Infinity],['-1e-400',-0],
    ['5e-324',Number.MIN_VALUE],['1.7976931348623157e308',Number.MAX_VALUE],
    ['NaN',NaN],['Infinity',Infinity],['-Infinity',-Infinity]
  ]){
    const bits=new BigUint64Array(new Float64Array([value]).buffer)[0]
    assert.equal(probe.decimalBits(token),bits.toString(16),token)
  }
  for(const token of ['','0b11','0o17','1.2.3','1e','1_0','malformed'])
    assert.equal(probe.decimalBits(token),'invalid',token)
  for(const file of ['world.wkt','africa.wkt'])probe.mountFixture(file,readFileSync(core+'/resources/testdata/'+file,'utf8'))
  // Java ClassLoader paths use forward slashes. Only expose upstream text fixtures
  // in this test module, never a host filesystem lookup from Wasm.
  const resources=core+'/resources/testdata'
  for(const entry of readdirSync(resources,{recursive:true,withFileTypes:true})){
    if(!entry.isFile() || !entry.name.endsWith('.csv'))continue
    const path=resolve(entry.parentPath,entry.name)
    const key=path.slice(resolve(resources).length+1).replaceAll('\\','/')
    probe.mountFixture('testdata/'+key,readFileSync(path,'utf8'))
  }
  let parsed=0
  probe.installXml(input=>{
    parsed++
    return execFileSync('java',['-cp',root,'XmlHost'],{
      input,encoding:'utf8',maxBuffer:32*1024*1024,timeout:30000
    })
  })
  return ()=>probe.resourceUse()+parsed
}

// Replay the writer half of the upstream GML round trips through the installed
// package. The original JUnit run remains independent of these subclasses.
export function gmlChecks(cases){
  const tests=cases.filter(t=>t.id.includes('.io.gml2.Static')&&t.id.endsWith('RoundTrip'))
  const routes=tests.map(({id,param},i)=>{
    const [type,name]=id.split('#')
    return `case ${i}: new ${type}(${param}) {
      protected void checkRoundTrip(org.locationtech.jts.geom.Geometry g) {
        if (gmlInput!=null) throw new AssertionError("Multiple round trips");
        gmlInput=g;
      }
    }.${name}(); break;`
  })
  const java=`
  private static org.locationtech.jts.geom.Geometry gmlInput;
  @org.teavm.jso.JSExport public static byte[] generateGmlInput(int index) throws Exception {
    gmlInput=null;
    switch(index) { ${routes.join('\n')} default: throw new AssertionError(); }
    return new org.locationtech.jts.io.WKBWriter().write(gmlInput);
  }
  @org.teavm.jso.JSExport public static boolean verifyGmlOutput(String xml) throws Exception {
    org.locationtech.jts.geom.Geometry expected=gmlInput;
    gmlInput=null;
    return expected.equalsExact(new org.locationtech.jts.io.gml2.GMLReader().read(xml,expected.getFactory()));
  }`
  function run(probe,jts,timing=false){
    const reader=new jts.io.WKBReader()
    const writer=new jts.io.gml2.GMLWriter()
    writer.setPrefix(null)
    writer.setNamespace(true)
    writer.setSrsName('foo')
    return tests.map(({id},i)=>{
      const row={id,op:'GMLWriter'}
      const start=timing&&performance.now()
      try{
        const geometry=reader.read(probe.generateGmlInput(i))
        const sink=jts.values.writer("<?xml version='1.0' encoding='UTF-8'?>\n")
        writer.write(geometry,sink)
        row.wasm=probe.verifyGmlOutput(jts.values.text(sink))?'pass':'fail'
      }catch(e){row.wasm='error';row.error=String(e)}
      if(timing)row.wasmMs=performance.now()-start
      return row
    })
  }
  return {java,run}
}
