import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackageFeed, SearchHit, Source, VersionDetails } from '../src/ecosystem.ts';
import { nugetRules } from '../src/ecosystems/nuget/rules.ts';
import { Feeds, latestSupported } from '../src/feeds.ts';

const hit = (id: string, source: string): SearchHit => ({
  id, version: '1.0.0', title: id, description: '', authors: '', owners: '', iconUrl: '',
  verified: false, vulnerable: false, deprecated: false, source,
});

const details = (id: string, version: string): VersionDetails => ({
  id, version, listed: true, title: id, description: '', authors: '', tags: [], iconUrl: '', projectUrl: '',
  licenseUrl: '', licenseExpression: '', published: '', vulnerabilities: [], dependencies: [],
});

/** In-memory feed: `packages` by id, or `error` thrown by every call. */
function fakeFeed(source: Source, packages: string[], total = packages.length, error?: string): PackageFeed {
  const fail = () => Promise.reject(new Error(error));
  return {
    source,
    search: (_q, skip, take) => (error ? fail() : Promise.resolve({ hits: packages.slice(skip, skip + take).map(id => hit(id, source.name)), total })),
    find: id => (error ? fail() : Promise.resolve(packages.includes(id) ? hit(id, source.name) : undefined)),
    versions: id => (error ? fail() : Promise.resolve(packages.includes(id) ? [details(id, '1.0.0')] : undefined)),
  };
}

const A: Source = { name: 'nuget.org', url: 'https://a/index.json' };
const B: Source = { name: 'private', url: 'https://b/index.json' };
const C: Source = { name: 'broken', url: 'https://c/index.json' };

function feeds(): Feeds {
  const byUrl = new Map<string, PackageFeed>([
    [A.url, fakeFeed(A, ['Serilog', 'Newtonsoft.Json', 'Dapper'], 10)],
    [B.url, fakeFeed(B, ['serilog', 'Internal.Lib'])],
    [C.url, fakeFeed(C, [], 0, 'unreachable')],
  ]);
  const f = new Feeds({ defaultSources: [A], feed: s => byUrl.get(s.url)!, normalizeId: id => id.toLowerCase() });
  f.setSources([A, B, C]);
  return f;
}

test('search merges every source, deduplicates ids and reports failures', async () => {
  const page = await feeds().search('', false, undefined, 0, 2);
  assert.deepEqual(page.hits.map(h => `${h.source}:${h.id}`), ['nuget.org:Serilog', 'nuget.org:Newtonsoft.Json', 'private:Internal.Lib']);
  assert.equal(page.hasMore, true); // nuget.org has 10 results.
  assert.deepEqual(page.errors, ['unreachable']);
});

test('search queries only the named source', async () => {
  const page = await feeds().search('', false, 'private', 0, 25);
  assert.deepEqual(page.hits.map(h => h.id), ['serilog', 'Internal.Lib']);
  assert.equal(page.hasMore, false);
  assert.deepEqual(page.errors, []);
});

test('summary comes from the first source that knows the package', async () => {
  const f = feeds();
  const found = await f.summary('Internal.Lib', false, undefined);
  assert.ok(found.found);
  assert.equal(found.hit?.source, 'private');
  assert.deepEqual(found.versions.map(v => v.version), ['1.0.0']);

  assert.deepEqual(await f.summary('Missing', false, undefined), { found: false, error: 'unreachable' });
  assert.deepEqual(await f.summary('Missing', false, 'private'), { found: false, error: undefined });
});

test('no configured source falls back to the default sources', () => {
  const f = new Feeds({ defaultSources: [A, B], feed: s => fakeFeed(s, []), normalizeId: id => id });
  f.setSources([C]);
  assert.deepEqual(f.names, ['broken']);
  f.setSources([]);
  assert.deepEqual(f.names, ['nuget.org', 'private']);
});

test('latestSupported falls back to the highest version the project supports', () => {
  const v = (version: string, group: string, listed = true): VersionDetails => ({
    ...details('JwtBearer', version), listed, dependencies: [{ group, packages: [] }],
  });
  const history = [v('10.0.0', 'net10.0'), v('10.0.1', 'net10.0'), v('10.0.2', 'net10.0', false), v('11.0.0-rc.1', 'net11.0'), v('11.0.1', 'net11.0')];
  assert.equal(latestSupported(history, '10.0.0', '11.0.1', ['net10.0'], nugetRules), '10.0.1');
  assert.equal(latestSupported(history, '10.0.1', '11.0.1', ['net10.0'], nugetRules), '');
  assert.equal(latestSupported(history, '10.0.0', '11.0.1', ['net11.0'], nugetRules), '11.0.1');
  // A version missing from the history (another source) is kept.
  assert.equal(latestSupported(history, '10.0.0', '12.0.0', ['net10.0'], nugetRules), '12.0.0');
  // Rules without framework support keep the reported version.
  assert.equal(latestSupported(history, '10.0.0', '11.0.1', ['net10.0'], { ...nugetRules, supports: undefined }), '11.0.1');
});
