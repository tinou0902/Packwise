import { errorMessage } from './errors.ts';
import type { Ecosystem, PackageFeed, PackageRules, SearchHit, Source, VersionDetails } from './ecosystem.ts';

export interface SearchPage {
  hits: SearchHit[];
  hasMore: boolean;
  /** One message per source that failed; the other sources' hits are still returned. */
  errors: string[];
}

export type Summary =
  | { found: true; hit?: SearchHit; versions: VersionDetails[] }
  | { found: false; error?: string };

/** What `Feeds` needs from an ecosystem. */
export type FeedProvider = Pick<Ecosystem, 'defaultSources' | 'feed' | 'normalizeId'>;

/** Queries the package sources of a root: one source by name, or all of them merged. */
export class Feeds {
  private readonly provider: FeedProvider;
  private sources: Source[];

  constructor(provider: FeedProvider) {
    this.provider = provider;
    this.sources = [...provider.defaultSources];
  }

  get names(): string[] {
    return this.sources.map(s => s.name);
  }

  /** Sets the configured sources; the ecosystem's default ones when there is none. */
  setSources(sources: readonly Source[]): void {
    this.sources = [...(sources.length > 0 ? sources : this.provider.defaultSources)];
  }

  /** Clients of the named source, or of every source when the name is undefined or unknown. */
  private clients(source: string | undefined): PackageFeed[] {
    const selected = source === undefined ? this.sources : this.sources.filter(s => s.name === source);
    return (selected.length > 0 ? selected : this.sources).map(s => this.provider.feed(s));
  }

  /** One page of results of every selected source, deduplicated by id (first source wins). */
  async search(query: string, prerelease: boolean, source: string | undefined, skip: number, take: number): Promise<SearchPage> {
    const results = await Promise.allSettled(this.clients(source).map(c => c.search(query, skip, take, prerelease)));
    const page: SearchPage = { hits: [], hasMore: false, errors: [] };
    const seen = new Set<string>();
    for (const r of results) {
      if (r.status === 'rejected') {
        page.errors.push(errorMessage(r.reason));
        continue;
      }
      page.hasMore ||= r.value.hits.length === take && skip + take < r.value.total;
      for (const hit of r.value.hits) {
        const key = this.provider.normalizeId(hit.id);
        if (seen.has(key)) continue;
        seen.add(key);
        page.hits.push(hit);
      }
    }
    return page;
  }

  /** Version history of a package from the first source (in configured order) that knows it; undefined if none does. */
  async versions(id: string): Promise<VersionDetails[] | undefined> {
    for (const c of this.clients(undefined)) {
      const versions = await c.versions(id).catch(() => undefined);
      if (versions) return versions;
    }
    return undefined;
  }

  /** Search hit and version history of a package, from the first source (in configured order) that knows it. */
  async summary(id: string, prerelease: boolean, source: string | undefined): Promise<Summary> {
    let firstError: string | undefined;
    for (const c of this.clients(source)) {
      const [hit, versions] = await Promise.allSettled([c.find(id, prerelease), c.versions(id)]);
      if (versions.status === 'rejected') {
        firstError ??= errorMessage(versions.reason);
        continue;
      }
      if (!versions.value) continue;
      return { found: true, hit: hit.status === 'fulfilled' ? hit.value : undefined, versions: versions.value };
    }
    return { found: false, error: firstError };
  }
}

/**
 * Highest version up to `latest` that a project resolved for `groups` can use, above `resolved` ("" when there is
 * none): the latest version the package manager reported may not support the project. `latest` itself when the
 * history does not have it (reported by another source) or the rules cannot tell.
 */
export function latestSupported(
  versions: readonly VersionDetails[],
  resolved: string,
  latest: string,
  groups: readonly string[],
  { compareVersions, isPrerelease, supports }: PackageRules,
): string {
  if (!supports || !versions.some(v => compareVersions(v.version, latest) === 0)) return latest;
  const prerelease = isPrerelease(latest);
  let best = '';
  for (const v of versions) {
    if (!v.listed || (!prerelease && isPrerelease(v.version))) continue;
    if (compareVersions(v.version, latest) > 0 || (resolved && compareVersions(v.version, resolved) <= 0)) continue;
    if ((!best || compareVersions(best, v.version) < 0) && supports(v, groups)) best = v.version;
  }
  return best;
}
