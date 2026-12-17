# Generated API 0.4.0

The [broad package](AUTO.md) now lets callers use the Java method name across overloads. Existing explicit aliases still work. The curated 39-method build is unchanged.

```js
const { jts } = await init()
const { GeometryFactory, Coordinate, Geometry } = jts.geom

const factory = GeometryFactory.newInstance()
const point = GeometryFactory.createPoint(factory, Coordinate.newInstance(3, 4))
const circle = Geometry.buffer(point, 2, 8)
```

TypeScript resolves the last call to `buffer(geometry: Geometry, distance: number, quadrantSegments: number): Geometry | null`. The editor shows JTS's method description, parameter notes, return description and exception information where the source provides them. Use null checks when consuming nullable results in strict TypeScript.

## How the build works

1. [Scan.java](../../tools/Scan.java) inventories public JVM signatures. [SourceDocs.java](../../tools/SourceDocs.java) uses the JDK compiler API to read source declarations and Javadocs without running annotation processors. The join key includes the declaring class, method or constructor name and ordered, erased parameter types. A missing match fails generation. The extractor looks up inherited descriptions for overrides.
2. [docs.mjs](../../tools/docs.mjs) expands common abbreviations, names the receiver, disambiguates duplicate labels and remaps parameter documentation. It converts Java references and common HTML tags into editor-friendly text. The [coverage report](../../results/overloads/documentation.json) records 3,339 Java parameters across 3,192 declarations. Of these declarations, 2,218 have direct documentation, 172 inherit documentation and 802 have no method description. Those 802 still provide names and upstream references. Class documentation is available for 406 of 427 types.
3. [dispatch.mjs](../../tools/dispatch.mjs) builds groups and computes which overloads are more specific using Java assignability. The Wasm bridge checks runtime types for opaque handles. [overloads.mjs](../../tools/overloads.mjs) tests argument count, primitive types, actual Java types, typed arrays and object-array elements before calling the selected method once. This avoids speculative calls to mutating operations.
4. [auto.mjs](../../tools/auto.mjs) writes Java, ES modules, TypeScript overload declarations, a signature inventory, source attribution and npm metadata. All generated outputs live in `target/auto/`. Only the development build needs JTS sources or a JDK.

The generator groups 953 signatures under 382 overloaded names. In 168 groups, at least two signatures have the same JS argument count. Instance methods take the receiver first, so static and instance methods can also share a name. Integer arguments in signed 32-bit range prefer an int overload over a double overload. There is no string-to-number conversion. Ambiguous or invalid calls throw TypeError and list explicit aliases. For example, an empty array alone cannot distinguish arrays of points from arrays of coordinates. Java null arguments and generic collections are not generally interchangeable with JS values.

## Rebuild and test

Use Node 24, JDK 21 and Maven 3.9. Run from the repository root.

```sh
npm ci
npm run build:auto
npm run test:auto
npm run pack:auto
```

The build uses the JTS version in pom.xml and first looks for the matching source archive beside the binary JAR. Otherwise it caches a download from Maven Central in target/. The 1.20.0 source archive is SHA-256 pinned. For an offline build with dependencies already installed, use `JTS_JAR` and `JTS_SOURCES_JAR` for custom paths.

The tests cover 990 existing JVM comparisons and [481 direct paths](../../results/overloads/natural.json) in both naming styles, including 151 overloaded signatures. The same paths run twice. The [TypeScript checks](../../bench/overloads.mjs) inspect the signatures and documentation resolved for [representative calls](../../bench/calls.ts), including negative type tests. The installed tarball also passed these checks and the [handle integration tests](../../bench/handles.mjs) in a separate local project. The suite checks that all exported names resolve, but does not execute every overload or validate every Javadoc reference.

The [measured runtime](../../results/overloads/size.json) is 791,706 bytes after compressing each runtime asset with Node gzip level 9, up 11,581 bytes from 0.3.0. The TypeScript declarations are separate from runtime JS and Wasm. Including declarations, usage notes and attribution, the npm tarball is 1,067,745 bytes. The [earlier benchmark](AUTOMATIC.md) applies to 0.3.0.
