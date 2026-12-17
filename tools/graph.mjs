// Build a private copy of JTS for the native Wasm target. The scanner,
// reference JVM and Maven cache always use the original artifact.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { jar } from './bindings.mjs'

export function graphJar(root, sources, decimalOnly=false) {
  // bindings.mjs verifies the pinned release and docs.mjs verifies the source jar.
  // Each transformation below also checks its expected match count.
  const cwd = resolve(root,'graph')
  mkdirSync(cwd,{recursive:true})
  const ring = 'org/locationtech/jts/geomgraph/EdgeRing.java'
  const chains = 'org/locationtech/jts/geomgraph/index/MonotoneChainIndexer.java'
  const graph = 'org/locationtech/jts/geomgraph/GeometryGraph.java'
  const noder = 'org/locationtech/jts/noding/MCIndexNoder.java'
  const hull = 'org/locationtech/jts/algorithm/ConvexHull.java'
  const simplifier = 'org/locationtech/jts/simplify/TopologyPreservingSimplifier.java'
  const polygonize = 'org/locationtech/jts/operation/polygonize/PolygonizeGraph.java'
  const wkt = 'org/locationtech/jts/io/WKTReader.java'
  const orientation = 'org/locationtech/jts/algorithm/CGAlgorithmsDD.java'
  const area = 'org/locationtech/jts/algorithm/Area.java'
  const polygon = 'org/locationtech/jts/geom/Polygon.java'
  const collection = 'org/locationtech/jts/geom/GeometryCollection.java'
  const pm = 'org/locationtech/jts/geom/PrecisionModel.java'
  const pixel = 'org/locationtech/jts/noding/snapround/HotPixel.java'
  const pixelIndex = 'org/locationtech/jts/noding/snapround/HotPixelIndex.java'
  const snap = 'org/locationtech/jts/noding/snapround/SnapRoundingNoder.java'
  const adder = 'org/locationtech/jts/noding/snapround/SnapRoundingIntersectionAdder.java'
  const intersector = 'org/locationtech/jts/algorithm/RobustLineIntersector.java'
  const files = decimalOnly ? [wkt] : [pm,pixel,pixelIndex,snap,adder,intersector,area,polygon,collection,orientation,ring,chains,graph,noder,hull,simplifier,polygonize,wkt]
  execFileSync('jar',['xf',resolve(sources),...files],{cwd})

  function edit(file,changes) {
    const path = resolve(cwd,file)
    let text = readFileSync(path,'utf8').replaceAll('\r\n','\n')
    for (const [before,after,count=1] of changes) {
      if (text.split(before).length!==count+1) throw Error('Unexpected JTS source in '+file)
      text = text.replaceAll(before,after)
    }
    writeFileSync(path,text)
  }

  // The JVM control keeps Double.parseDouble. The TeaVM bridge installs
  // the host decimal conversion before any exported operation runs.
  edit(wkt,[
    ['public class WKTReader\n{',`public class WKTReader
{
  public static java.util.function.ToDoubleFunction<String> parseOrdinate = Double::parseDouble;`],
    ['return Double.parseDouble(tokenizer.sval);','return parseOrdinate.applyAsDouble(tokenizer.sval);']
  ])
  if (decimalOnly) return compile()

  // Accumulate lengths during the original checked traversal. Replay its
  // ordered directed edges once to fill the final array, using the original
  // forward/reverse and shared endpoint logic in addPoints.
  edit(ring,[
    ['private List pts = new ArrayList();','private Coordinate[] pts;\n  private int nextPoint;'],
    ['(Coordinate) pts.get(i);  }','pts[i];  }'],
    [`    Coordinate[] coord = new Coordinate[pts.size()];
    for (int i = 0; i < pts.size(); i++) {
      coord[i] = (Coordinate) pts.get(i);
    }
    ring = geometryFactory.createLinearRing(coord);`,
     '    ring = geometryFactory.createLinearRing(pts);'],
    ['boolean isFirstEdge = true;', 'int pointCount = 1;'],
    [`      addPoints(de.getEdge(), de.isForward(), isFirstEdge);
      isFirstEdge = false;`, '      pointCount += de.getEdge().getNumPoints() - 1;'],
    [`    } while (de != startDe);
  }

  public int getMaxNodeDegree()`, `    } while (de != startDe);
    pts = new Coordinate[pointCount];
    for (int i = 0; i < edges.size(); i++) {
      DirectedEdge part = (DirectedEdge) edges.get(i);
      addPoints(part.getEdge(), part.isForward(), i == 0);
    }
  }

  public int getMaxNodeDegree()`],
    ['pts.add(edgePts[i]);','pts[nextPoint++] = edgePts[i];',2]
  ])
  // This changes capacity only. IntArrayList still expands for jagged edges.
  edit(chains,[
    ['new IntArrayList(pts.length / 2)','new IntArrayList(Math.min(64, pts.length / 2))']
  ])
  // With self-comparisons disabled a lone edge has no eligible pairs.
  // Keep the regular pass for multiple rings and all self-intersection tests.
  edit(graph,[
    ['    esi.computeIntersections(edges, si, computeAllSegments);',
     '    if (computeAllSegments || edges.size() > 1) esi.computeIntersections(edges, si, computeAllSegments);']
  ])
  // HPRtree.query(env) creates a fresh visitor and list for each chain.
  // Keep their lifetime local to this traversal and preserve query order.
  edit(noder,[
    ['    for (Iterator i = monoChains.iterator(); i.hasNext(); ) {',
     `    org.locationtech.jts.index.ArrayListVisitor visitor = new org.locationtech.jts.index.ArrayListVisitor();
    List overlapChains = visitor.getItems();
    for (Iterator i = monoChains.iterator(); i.hasNext(); ) {`],
    ['      List overlapChains = index.query(queryEnv);',
     '      overlapChains.clear();\n      index.query(queryEnv, visitor);']
  ])
  // The two-vertex hull uses the default 16-bucket HashSet on OpenJDK.
  // Reproduce its bucket order, preserving insertion order for ties.
  // Larger hulls already sort their unique points before the scan.
  edit(hull,[
    ['return geomFactory.createLineString(uniquePts);',`int first = uniquePts[0].hashCode();
      int second = uniquePts[1].hashCode();
      if (((first ^ (first >>> 16)) & 15) > ((second ^ (second >>> 16)) & 15)) {
        Coordinate tmp = uniquePts[0];
        uniquePts[0] = uniquePts[1];
        uniquePts[1] = tmp;
      }
      return geomFactory.createLineString(uniquePts);`],
    ['Set<Coordinate> uniquePts = new HashSet<Coordinate>();',
     'Set<Coordinate> uniquePts = maxPts == 2 ? new java.util.LinkedHashSet<Coordinate>() : new HashSet<Coordinate>();']
  ])
  const traversal = readFileSync(new URL('./line-order.java.inc',import.meta.url),'utf8')
  edit(simplifier,[
    ['  static class LineStringTransformer',traversal+'  static class LineStringTransformer'],
    ['lineSimplifier.simplify(linestringMap.values());','lineSimplifier.simplify(traversalOrder());'],
    ['new HashMap<LineString, TaggedLineString>()','new java.util.LinkedHashMap<LineString, TaggedLineString>()']
  ])
  // Identity hashes change across allocations. Use the order of input
  // directed edges when selecting a starting point for each polygon ring.
  edit(polygonize,[
    ['    this.factory = factory;', '    this.factory = factory;\n    dirEdges = new java.util.LinkedHashSet();']
  ])
  // The helper is private to this Wasm build. Round once across every
  // shell, hole and nested collection, even if a ring alone overflows.
  const exact = 'org/locationtech/jts/algorithm/ExactArea.java'
  copyFileSync(new URL('./ExactArea.java',import.meta.url),resolve(cwd,exact))
  files.push(exact)
  edit(area,['Coordinate[]','CoordinateSequence'].map(type=>{
    const signature = 'public static double ofRingSigned('+type+' ring)\n  {'
    return [signature,signature+`
    if (ExactArea.enabled) {
      double result = ExactArea.signed(ring);
      if (!Double.isNaN(result)) return result;
    }`]
  }))
  for (const file of [polygon,collection]) {
    const signature = 'public double getArea()\n  {'
    edit(file,[[signature,signature+`
    if (org.locationtech.jts.algorithm.ExactArea.enabled) {
      double result = org.locationtech.jts.algorithm.ExactArea.measure(this);
      if (!Double.isNaN(result)) return result;
    }`]])
  }
  const grid = 'org/locationtech/jts/algorithm/ExactGrid.java'
  copyFileSync(new URL('./ExactGrid.java',import.meta.url),resolve(cwd,grid))
  files.push(grid)
  const gridImport = 'import org.locationtech.jts.algorithm.ExactGrid;'
  const imports = ['import org.locationtech.jts.geom.Coordinate;',gridImport+'\nimport org.locationtech.jts.geom.Coordinate;']
  edit(pm,[
    ['package org.locationtech.jts.geom;', 'package org.locationtech.jts.geom;\n'+gridImport],
    ['  private double gridSize;',`  private double gridSize;
  private transient ExactGrid exactGrid;

  public ExactGrid exactGrid() {
    if (exactGrid == null && ExactGrid.enabled && modelType == FIXED)
      exactGrid = ExactGrid.create(scale, gridSize);
    return exactGrid;
  }`],
    ['\t  if (gridSize > 0) {',`\t  if (ExactGrid.enabled && exactGrid() != null) return exactGrid.snap(val);
  \t  if (gridSize > 0) {`]
  ])
  edit(pixel,[imports,
    ['  private double scaleFactor;', '  private double scaleFactor;\n  private final ExactGrid grid;'],
    ['    originalPt = pt;',`    this(pt,scaleFactor,ExactGrid.create(scaleFactor,0));
  }

  HotPixel(Coordinate pt, double scaleFactor, ExactGrid grid) {
    this.grid = grid;
    originalPt = pt;`],
    ['    if (scaleFactor != 1.0) {','    if (grid != null) return;\n    if (scaleFactor != 1.0) {'],
    ['    double x = scale(p.x);','    if (grid != null) return grid.contains(originalPt,p);\n    double x = scale(p.x);'],
    ['    if (scaleFactor == 1.0)\n      return intersectsScaled',`    if (grid != null) return grid.intersects(originalPt,p0,p1);
    if (scaleFactor == 1.0)
      return intersectsScaled`]
  ])
  edit(pixelIndex,[['new HotPixel(pRound, scaleFactor);','new HotPixel(pRound, scaleFactor, precModel.exactGrid());']])
  edit(intersector,[
    ['      precisionModel.makePrecise(intPt);',`      if (precisionModel.exactGrid() != null) {
        Coordinate snapped = CGAlgorithmsDD.exactIntersection(p1,p2,q1,q2,precisionModel.exactGrid());
        if (snapped != null) return snapped;
      }
      precisionModel.makePrecise(intPt);`]
  ])
  edit(snap,[
    ['new SnapRoundingIntersectionAdder(nearnessTol);', 'new SnapRoundingIntersectionAdder(nearnessTol,pm.exactGrid());']
  ])
  edit(adder,[imports,
    ['  private final LineIntersector li;', '  private final LineIntersector li;\n  private final ExactGrid grid;'],
    ['    this.nearnessTol =  nearnessTol;',`    this(nearnessTol,null);
  }

  SnapRoundingIntersectionAdder(double nearnessTol, ExactGrid grid) {
    this.grid = grid;
    this.nearnessTol =  nearnessTol;`],
    ['      if (li.isInteriorIntersection()) {',`      if (grid != null && li.isProper()) {
        Coordinate rounded = org.locationtech.jts.algorithm.CGAlgorithmsDD.exactIntersection(p00,p01,p10,p11,grid);
        Coordinate hit = li.getIntersection(0);
        if (rounded != null) {
          // Keep proper crossings as pixels until both segments snap.
          // Splitting at even a correctly classified double can deflect
          // the remainder of the edge past another crossing pixel.
          rounded.setZ(hit.getZ());
          intersections.add(rounded);
          return;
        }
      }
      if (li.isInteriorIntersection()) {`]
  ])
  const adaptive = readFileSync(new URL('./orientation.java.inc',import.meta.url),'utf8')
  const intersection = readFileSync(new URL('./intersection.java.inc',import.meta.url),'utf8')
  edit(orientation,[
    ['import org.locationtech.jts.math.DD;', 'import org.locationtech.jts.math.DD;\nimport java.math.BigInteger;'],
    ['  private CGAlgorithmsDD() {}', '  private CGAlgorithmsDD() {}\n'+adaptive+intersection],
    ['    DD px = new DD(p1.y)',`    if (robustIntersection) return exactIntersection(p1,p2,q1,q2);
    return stockIntersection(p1,p2,q1,q2);
  }

  private static Coordinate stockIntersection(Coordinate p1, Coordinate p2, Coordinate q1, Coordinate q2) {
    DD px = new DD(p1.y)`],
    ['    // fast filter for orientation index',`    if (robustOrientation) return adaptiveIndex(p1x,p1y,p2x,p2y,qx,qy);
    return stockIndex(p1x,p1y,p2x,p2y,qx,qy);
  }

  private static int stockIndex(double p1x, double p1y, double p2x, double p2y, double qx, double qy) {
    // fast filter for orientation index`]
  ])
  return compile()

  function compile() {
    execFileSync('javac',['--release','8','-cp',resolve(jar),'-d','.',...files],{cwd})
    const output = resolve(cwd,'jts-core-graph.jar')
    copyFileSync(jar,output)
    execFileSync('jar',['uf',output,...files.map(file=>file.replace('.java','.class'))],{cwd})
    return output
  }
}
