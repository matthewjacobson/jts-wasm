# Contributing

Use a feature branch and open a pull request against main. Describe what changed, why, and the tests you ran. For security reports, use the [private channel](SECURITY.md).

## Local checks

Use Node 24, JDK 21, Maven 3.9, curl and unzip.

```sh
npm ci
npm run build
npm test
npm run release:check
npx playwright-core install chromium firefox webkit
npm run test:packed
npm ci --prefix examples/vite --ignore-scripts
npm run test:integration
```

Run `npm run test:migration` for changes affecting JSTS consumers. See [development](docs/DEVELOPMENT.md) for worker, upstream and stress tests. Use `npm run docs` for an offline API reference.

For the [playground](examples/playground/) or [engineering article](tools/community/), run `npm run build:site` and `npm run test:site -- --all` after the checks above. See [site maintenance](docs/REFERENCE.md#public-site) for fixtures, screenshots and deployment. For usage questions and ideas, visit [Discussions](https://github.com/matthewjacobson/jts-wasm/discussions).

## Changes to generated code

Edit the generator or templates in `tools/` and add a regression case. Leave upstream JTS sources untouched. Keep algorithm experiments separate from the primary build. Document any changes to overloads, exported types, runtime dependencies or compatibility, and review the [upgrade process](UPGRADES.md) before changing a pin.

For geometry bugs include minimal, anonymized WKT or GeoJSON, the precision model, operation, expected result and runtime versions. A comparison to the matching JVM release is useful when available. Keep credentials, private geodata, build outputs and npm archives out of commits.
