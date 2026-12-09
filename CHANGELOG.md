# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## 2.1.0 (2026-12-08)

### Security
- `can()` only uses roles that were requested; extra roles returned by an adapter are ignored (previously granted).
- `MemoryAdapter` caches roles in a `Map` (names like `__proto__` / `constructor` no longer resolve to `Object.prototype`).
- Permission scopes copy their own fields, including nested plain objects and arrays.
- Removed direct runtime dependencies on `lodash` and `ajv`. The role validator is tested against
  the original JSON schema and runs without dynamic code generation.
- CI runs type-check and tests before publishing, and publishes with npm provenance.

### Performance
- Role validation runs without recompiling a schema on every `can()`. Duplicate checks group
  ordinary resources and actions by name before comparing their contents.
- The Node package loads its runtime dependencies separately, and the browser bundle uses UMD
  with the `window.SimpleAccess` global.

### Bug Fixes
- `ErrorEx.VALIDATION_ERROR` now has a runtime value (`error.name` was `undefined`).
- Duplicate role names (`["admin", "admin"]`) no longer throw with adapters that return each role once.

### Tooling
- Oxlint replaces the (never installed) ESLint config; Oxfmt replaces Prettier; Vite replaces webpack for the
  browser bundle (`lib/` is built by `tsc`). Vitest replaces mocha/chai/nyc/ts-node (tests are type-checked
  with `npm run typecheck`). CI runs type, lint and format checks before publishing.
- CI builds with Node 24. The published package supports Node 20 and npm 9.

### 1.0.1 (2022-10-02)


### Bug Fixes

* adding data directory ([790ee3a](https://github.com/m-elbably/simple-access/commit/790ee3ad6039ce519ebc5cc07d647c79254024d3))
* README.md ([922cdc6](https://github.com/m-elbably/simple-access/commit/922cdc6f35ad77e46bdde825177a7a1dc194ef90))
### 1.0.0 (2022-10-02)
