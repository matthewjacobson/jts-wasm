# Distribution inventory

| Material | Terms and source | Included files |
| --- | --- | --- |
| Original bindings, generator, workers and examples | Apache-2.0 | [LICENSE](../LICENSE) and [NOTICE](../NOTICE) |
| Compiled JTS Core and adapted Javadocs | [JTS dual licensing](https://github.com/locationtech/jts/blob/1.20.0/LICENSES.md), using the [EDL 1.0 option](../tools/LICENSE_EDLv1.txt) | target/engine/JTS-NOTICES.txt with source credits and terms |
| TeaVM loader and class library | [Apache-2.0](https://github.com/konsoletyper/teavm/blob/0.17.1/LICENSE) and [upstream attribution](https://github.com/konsoletyper/teavm/blob/0.17.1/NOTICE) | target/engine/TEAVM-NOTICES.txt, NOTICE and a change notice in runtime.mjs |
| Joda-Time and JZlib on the TeaVM classpath | [Joda-Time](https://www.joda.org/joda-time/license.html) and [JZlib](https://github.com/ymnk/jzlib/blob/1.1.3/LICENSE.txt) | Apache license, Joda.org attribution and JZlib BSD terms in the distribution |

Only Core is compiled from JTS. The primary engine applies TeaVM transformations for collection order, cloning and decimal parsing and adapts the generated module loader. JTS source files stay unchanged. The Range example also credits its adapted JTS test boundaries. Its optional comparison builds have separate third-party notices. npm development tools, benchmark engines, test fixtures and research outputs are outside the npm package allowlist.

On upgrades, review upstream licenses, NOTICE files, new classpath dependencies, adapted documentation and runtime changes. Check the archive contents against the explicit package allowlist and preserve the license and notice files when bundling. These checks document the current inputs and do not determine the terms for future third-party additions.

The Pages examples include engine notices and dependency licenses. Parcel desk uses [Cadastre Etalab](https://cadastre.data.gouv.fr/datasets/cadastre-etalab) data from 1 January 2025 under [Licence Ouverte 2.0](https://www.data.gouv.fr/pages/legal/licences/etalab-2-0). It selects parcel IDs and projects coordinates for demonstration. Its comparison engine is [JSTS](https://github.com/bjornharrtell/jsts) under the EDL 1.0 option. The comparison engine and parcel data stay outside the npm distribution.
