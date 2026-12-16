import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { VersionDetails } from '../src/ecosystem.ts';
import { parseFramework, supportsFrameworks } from '../src/ecosystems/nuget/frameworks.ts';

const version = (...groups: string[]): VersionDetails => ({
  id: 'P', version: '1.0.0', listed: true, title: '', description: '', authors: '', tags: [], iconUrl: '', projectUrl: '',
  licenseUrl: '', licenseExpression: '', published: '', vulnerabilities: [],
  dependencies: groups.map(group => ({ group, packages: [] })),
});

test('parseFramework reads short and long framework names', () => {
  assert.deepEqual(parseFramework('net10.0'), { family: 'core', version: [10, 0], platform: '' });
  assert.deepEqual(parseFramework('net11.0-android37.0'), { family: 'core', version: [11, 0], platform: 'android' });
  assert.deepEqual(parseFramework('.NETStandard2.0'), { family: 'standard', version: [2, 0], platform: '' });
  assert.deepEqual(parseFramework('.NETFramework4.6.2'), { family: 'framework', version: [4, 6, 2], platform: '' });
  assert.deepEqual(parseFramework('net48'), { family: 'framework', version: [4, 8, 0], platform: '' });
  assert.deepEqual(parseFramework('netcoreapp3.1'), { family: 'core', version: [3, 1], platform: '' });
  assert.equal(parseFramework('MonoAndroid10'), undefined);
});

test('a net10.0 project cannot use a package built for net11.0 only', () => {
  assert.equal(supportsFrameworks(version('net11.0'), ['net10.0']), false);
  assert.equal(supportsFrameworks(version('net10.0'), ['net10.0']), true);
  assert.equal(supportsFrameworks(version('net11.0'), ['net11.0']), true);
});

test('.NET Standard and .NET Framework assets follow NuGet compatibility', () => {
  const lib = version('.NETFramework4.6.2', '.NETStandard2.0', 'net11.0');
  assert.equal(supportsFrameworks(lib, ['net10.0']), true);
  assert.equal(supportsFrameworks(lib, ['net472']), true);
  assert.equal(supportsFrameworks(version('.NETStandard2.1'), ['net48']), false);
  assert.equal(supportsFrameworks(version('.NETStandard2.0'), ['netstandard2.0']), true);
  assert.equal(supportsFrameworks(version('net8.0'), ['netstandard2.0']), false);
});

test('platform-specific assets need the same platform', () => {
  assert.equal(supportsFrameworks(version('net10.0-windows7.0'), ['net10.0']), false);
  assert.equal(supportsFrameworks(version('net10.0'), ['net10.0-windows']), true);
  assert.equal(supportsFrameworks(version('net10.0-windows10.0.19041'), ['net10.0-windows10.0.19041.0']), true);
});

test('every framework of a multi-targeted project must be supported', () => {
  assert.equal(supportsFrameworks(version('net10.0'), ['net8.0', 'net10.0']), false);
  assert.equal(supportsFrameworks(version('net8.0'), ['net8.0', 'net10.0']), true);
});

test('unknown information counts as supported', () => {
  assert.equal(supportsFrameworks(version(), ['net10.0']), true);
  assert.equal(supportsFrameworks(version('any'), ['net10.0']), true);
  assert.equal(supportsFrameworks(version('MonoAndroid10', 'net11.0'), ['net10.0']), true);
  assert.equal(supportsFrameworks(version('net11.0'), ['uap10.0']), true);
});
