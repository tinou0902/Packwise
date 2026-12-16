import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAssets } from '../src/ecosystems/nuget/assets.ts';
import { parseList } from '../src/ecosystems/nuget/model.ts';

const LIST = JSON.stringify({
  version: 1,
  projects: [{
    path: '/src/App/App.csproj',
    frameworks: [{
      framework: 'net10.0',
      topLevelPackages: [{ id: 'Microsoft.Extensions.Logging', requestedVersion: '8.0.0', resolvedVersion: '8.0.0' }],
      transitivePackages: [
        { id: 'Microsoft.Extensions.DependencyInjection', resolvedVersion: '8.0.0' },
        { id: 'Microsoft.Extensions.Primitives', resolvedVersion: '8.0.0' },
        { id: 'Serilog', resolvedVersion: '4.0.0' },
        { id: 'System.Memory', resolvedVersion: '4.5.5' },
      ],
    }],
  }],
});

// Trimmed from a real restore: App references Logging and the Lib project, which references Serilog.
const ASSETS = JSON.stringify({
  version: 3,
  targets: {
    'net10.0': {
      'Microsoft.Extensions.Logging/8.0.0': { type: 'package', dependencies: { 'Microsoft.Extensions.DependencyInjection': '8.0.0', 'Microsoft.Extensions.Options': '8.0.0' } },
      'Microsoft.Extensions.DependencyInjection/8.0.0': { type: 'package' },
      'Microsoft.Extensions.Options/8.0.0': { type: 'package', dependencies: { 'Microsoft.Extensions.Primitives': '8.0.0' } },
      'Microsoft.Extensions.Primitives/8.0.0': { type: 'package' },
      'Serilog/4.0.0': { type: 'package' },
      'Lib/1.0.0': { type: 'project', dependencies: { Serilog: '4.0.0' } },
    },
    'net8.0': {
      'Microsoft.Extensions.Logging/8.0.0': { type: 'package', dependencies: { 'System.Memory': '4.5.5' } },
      'System.Memory/4.5.5': { type: 'package' },
    },
    'net10.0/win-x64': {
      'Microsoft.Extensions.Logging/8.0.0': { type: 'package', dependencies: { 'Microsoft.Extensions.Primitives': '8.0.0' } },
      'Microsoft.Extensions.Primitives/8.0.0': { type: 'package', dependencies: { 'Serilog': '4.0.0' } },
    },
  },
  libraries: {
    'Lib/1.0.0': { type: 'project', path: '../Lib/Lib.csproj', msbuildProject: '../Lib/Lib.csproj' },
  },
  project: {
    restore: {
      projectPath: '/src/App/App.csproj',
      frameworks: { 'net10.0': { projectReferences: { '/src/Lib/Lib.csproj': {} } }, 'net8.0': { projectReferences: { '/src/Lib/Lib.csproj': {} } } },
    },
    frameworks: { 'net10.0': { dependencies: { 'Microsoft.Extensions.Logging': {} } }, 'net8.0': { dependencies: { 'Microsoft.Extensions.Logging': {} } } },
  },
});

test('assets file: origins of transitive packages', () => {
  const data = parseList(LIST);
  applyAssets(data, ASSETS);
  const via = (id: string) => data.packages.get(id.toLowerCase())?.via;
  assert.deepEqual(via('Microsoft.Extensions.DependencyInjection'), ['Microsoft.Extensions.Logging']);
  assert.deepEqual(via('Microsoft.Extensions.Primitives'), ['Microsoft.Extensions.Logging'], 'through Options, and RID targets are ignored');
  assert.deepEqual(via('System.Memory'), ['Microsoft.Extensions.Logging'], 'every framework counts');
  assert.deepEqual(via('Serilog'), ['Lib.csproj'], 'referenced projects are origins too');
  assert.equal(via('Microsoft.Extensions.Logging'), undefined);
});
