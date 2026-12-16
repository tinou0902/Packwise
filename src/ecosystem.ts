/**
 * What the package manager needs from a package ecosystem (NuGet, npm…), and the data shared by every ecosystem.
 * Type-only: the webview bundle imports it too, so it must not pull Node or VS Code modules.
 */

import type { Advisory } from './advisory.ts';

export type EcosystemId = 'nuget' | 'npm' | 'pypi';

/** Package identity and version rules; pure, so the webview can use them too. */
export interface PackageRules {
  /** Key under which two spellings of the same package id are equal (lower-cased for NuGet). */
  normalizeId(id: string): string;
  /** Orders two versions (negative when `a` is older). */
  compareVersions(a: string, b: string): number;
  isPrerelease(version: string): boolean;
  /**
   * Can a project resolved for `groups` (its target frameworks) use this version? Only for ecosystems whose
   * CLI reports updates the project cannot take (NuGet); absent means always.
   */
  supports?(version: VersionDetails, groups: readonly string[]): boolean;
}

export interface Package {
  id: string;
  /** Range declared in the project file ("" for transitive packages). */
  requested: string;
  /** Highest resolved version across groups. */
  resolved: string;
  /** Latest stable version reported by the package manager ("" = unknown or up to date). */
  latest: string;
  /** Referenced directly by the project file. */
  isDirect: boolean;
  /** Kind of a direct reference other than a regular one, shown as a badge (npm: "dev", "peer", "optional"; PyPI: a dependency group or "[extra]"). */
  kind?: string;
  /**
   * Transitive packages: the direct references (packages, or referenced projects for NuGet) whose dependencies pull
   * it in. undefined = unknown.
   */
  via?: string[];
  vulnerabilities: Advisory[];
}

export interface ProjectData {
  /** Groups the packages are resolved for (target frameworks for NuGet). */
  groups: string[];
  /** Packages merged across groups, keyed by normalized id. */
  packages: Map<string, Package>;
}

export interface LoadResult {
  data: ProjectData;
  /**
   * Set when latest versions or vulnerabilities could not be fetched (offline, unreachable feed…), or when the
   * project is read-only (managed by a package manager Packwise cannot drive yet).
   */
  warnings: ('outdated' | 'vulnerable' | 'readOnly')[];
}

export interface Source {
  name: string;
  /** Registry URL (the service index …/index.json for NuGet). */
  url: string;
}

export interface Deprecation {
  reasons: string[];
  message: string;
  alternateId: string;
}

export interface Dependencies {
  /** Dependency group (target framework for NuGet). */
  group: string;
  packages: { id: string; range: string }[];
}

/** Metadata of one package version. */
export interface VersionDetails {
  id: string;
  version: string;
  listed: boolean;
  title: string;
  description: string;
  authors: string;
  tags: string[];
  iconUrl: string;
  projectUrl: string;
  licenseUrl: string;
  licenseExpression: string;
  /** ISO date ("" = unknown). */
  published: string;
  vulnerabilities: Advisory[];
  deprecation?: Deprecation;
  /** undefined = unknown (PyPI only gives the dependencies of the latest version). */
  dependencies?: Dependencies[];
  /** Page of this version on the public gallery of the source (nuget.org…), when there is one. */
  galleryUrl?: string;
  /** Where to report the package to the gallery, when it accepts reports. */
  reportUrl?: string;
}

/** One search hit (latest matching version). */
export interface SearchHit {
  id: string;
  version: string;
  title: string;
  description: string;
  authors: string;
  owners: string;
  iconUrl: string;
  /** undefined = unknown. */
  totalDownloads?: number;
  verified: boolean;
  vulnerable: boolean;
  deprecated: boolean;
  source: string;
}

/** What the package manager needs from a package source (an HTTP client, or a fake in tests). */
export interface PackageFeed {
  readonly source: Source;
  search(query: string, skip: number, take: number, prerelease: boolean): Promise<{ hits: SearchHit[]; total: number }>;
  find(id: string, prerelease: boolean): Promise<SearchHit | undefined>;
  versions(id: string): Promise<VersionDetails[] | undefined>;
}

export interface AddOptions {
  /** New reference as a development dependency (ecosystems with `hasDevDependencies`). */
  dev?: boolean;
}

/**
 * One package ecosystem. A root (a solution for NuGet) groups projects (`.csproj`); the CLI of the ecosystem
 * reads and changes the packages of each project, and its package sources are queried over HTTP.
 */
export interface Ecosystem extends PackageRules {
  readonly id: EcosystemId;
  /** Display name ("NuGet"). */
  readonly label: string;
  /** Root files to look for in the workspace. */
  readonly rootGlob: string;
  /** Folders skipped when looking for roots. */
  readonly excludeGlob: string;
  /** Project files to watch for changes. */
  readonly projectGlob: string;
  /** Sources used when none is configured. */
  readonly defaultSources: readonly Source[];
  /** Packages can be installed as development dependencies (`add` then honours `options.dev`). */
  readonly hasDevDependencies: boolean;

  /** Keeps the actual roots among the files matching `rootGlob` (absolute paths). */
  filterRoots(files: string[]): Promise<string[]>;
  /** Display name of a root file. */
  rootName(rootFile: string): string;
  /** Display name of a project file. */
  projectName(projectFile: string): string;
  /** Project files of a root that exist on disk, as absolute paths in root order. */
  projectsOf(rootFile: string): Promise<string[]>;

  /**
   * Optional step run once before loading projects of a root, so that each load can skip it (NuGet restores them
   * all with one `dotnet restore`). A failure is not fatal: the loads then report their own errors.
   */
  prepare?(rootFile: string, projectFiles: string[]): Promise<void>;
  /** Packages of a project. */
  load(projectFile: string): Promise<LoadResult>;
  /** Latest version of each direct package including prereleases (normalized id → version). */
  loadLatestPrerelease(projectFile: string): Promise<Map<string, string>>;
  /** Adds a package reference, or changes its version when already referenced (keeping its kind). */
  add(projectFile: string, id: string, version: string, options?: AddOptions): Promise<void>;
  remove(projectFile: string, id: string): Promise<void>;

  /** Package sources configured for a root. */
  sources(rootFile: string): Promise<Source[]>;
  /** Client of a source, shared by every panel (with its caches). */
  feed(source: Source): PackageFeed;
  /** Drops every cached source client. */
  resetFeeds(): void;
}
