import assert from 'assert'
import {
  compareVersions,
  isUpdateAvailable,
  normalizeVersion,
  parseBlockyVersionFromHtml,
} from '../versionService'

assert.strictEqual(normalizeVersion('0.38.0'), 'v0.38.0')
assert.strictEqual(normalizeVersion('v0.38.0'), 'v0.38.0')

assert.strictEqual(
  parseBlockyVersionFromHtml('<span>Version v0.38.0   Build time 2026-12-04</span>'),
  'v0.38.0',
)
assert.strictEqual(parseBlockyVersionFromHtml('<span>Version 0.37.2 Build time unknown</span>'), 'v0.37.2')
assert.strictEqual(parseBlockyVersionFromHtml('<span>Version dev Build time unknown</span>'), null)
assert.strictEqual(parseBlockyVersionFromHtml('<p>no version here</p>'), null)

assert.strictEqual(compareVersions('v0.38.0', 'v0.39.0'), -1)
assert.strictEqual(compareVersions('v0.39.0', 'v0.39.0'), 0)
assert.strictEqual(compareVersions('v0.40.0', 'v0.39.9'), 1)
assert.strictEqual(compareVersions('v0.100.0', 'v0.99.9'), 1)
assert.strictEqual(compareVersions('dev', 'v0.38.0'), null)

assert.strictEqual(isUpdateAvailable('v0.38.0', 'v0.39.0'), true)
assert.strictEqual(isUpdateAvailable('v0.39.0', 'v0.39.0'), false)
assert.strictEqual(isUpdateAvailable('v0.40.0', 'v0.39.0'), false)
assert.strictEqual(isUpdateAvailable(null, 'v0.39.0'), null)

console.log('versionService smoke test: ALL PASSED')
