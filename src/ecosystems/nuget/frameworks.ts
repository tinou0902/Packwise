import type { VersionDetails } from '../../ecosystem.ts';

/**
 * Target framework compatibility, close enough to NuGet's rules to tell which package versions a project can use.
 * `dotnet list package --outdated` ignores the project's frameworks (it reports 11.0.x of an ASP.NET Core package
 * to a net10.0 project), so the versions offered are checked against the dependency groups of the package, one per
 * framework it targets. Pure: the webview uses it too.
 */

type Family = 'core' | 'standard' | 'framework';

interface Framework {
  family: Family;
  /** [major, minor, patch]. */
  version: number[];
  /** Lower-cased OS of a platform-specific framework (`net10.0-windows`), "" otherwise. */
  platform: string;
}

const compare = (a: number[], b: number[]) => {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

const dotted = (s: string) => s.split('.').map(Number);

/** Undefined for a framework this module does not know (Xamarin, portable profiles…). */
export function parseFramework(name: string): Framework | undefined {
  const s = name.trim().toLowerCase();
  // Long names, as in registrations: .NETCoreApp3.1, .NETStandard2.0, .NETFramework4.6.2.
  let m = /^\.net(coreapp|standard|framework)(\d+(?:\.\d+){0,2})$/.exec(s);
  if (m) return { family: m[1] === 'coreapp' ? 'core' : m[1] === 'standard' ? 'standard' : 'framework', version: dotted(m[2]), platform: '' };
  // net5.0+, with an optional platform (net10.0-windows, net11.0-android37.0).
  m = /^net(\d+)\.(\d+)(?:-([a-z]+)[\d.]*)?$/.exec(s);
  if (m && Number(m[1]) >= 5) return { family: 'core', version: [Number(m[1]), Number(m[2])], platform: m[3] ?? '' };
  m = /^netcoreapp(\d+\.\d+)$/.exec(s);
  if (m) return { family: 'core', version: dotted(m[1]), platform: '' };
  m = /^netstandard(\d+\.\d+)$/.exec(s);
  if (m) return { family: 'standard', version: dotted(m[1]), platform: '' };
  // net48, net472, net462: one digit per part.
  m = /^net(\d)(\d)(\d)?$/.exec(s);
  if (m) return { family: 'framework', version: [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)], platform: '' };
  return undefined;
}

/** Lowest .NET Framework that implements each .NET Standard version (NuGet's mapping); 2.1 has none. */
const STANDARD_ON_FRAMEWORK: [number[], number[]][] = [
  [[2, 0], [4, 6, 1]],
  [[1, 4], [4, 6, 1]],
  [[1, 3], [4, 6]],
  [[1, 2], [4, 5, 1]],
  [[1, 0], [4, 5]],
];

/** Can a project targeting `project` use assets built for `target`? */
function accepts(project: Framework, target: Framework): boolean {
  switch (project.family) {
    case 'core':
      if (target.family === 'core')
        return compare(target.version, project.version) <= 0 && (!target.platform || target.platform === project.platform);
      if (target.family === 'standard')
        return compare(target.version, compare(project.version, [3, 0]) >= 0 ? [2, 1] : compare(project.version, [2, 0]) >= 0 ? [2, 0] : [1, 6]) <= 0;
      // .NET Framework assets are used through AssetTargetFallback (warning NU1701) since .NET Core 2.0.
      return compare(project.version, [2, 0]) >= 0;
    case 'standard':
      return target.family === 'standard' && compare(target.version, project.version) <= 0;
    case 'framework':
      if (target.family === 'framework') return compare(target.version, project.version) <= 0;
      if (target.family === 'standard') {
        const min = STANDARD_ON_FRAMEWORK.find(([std]) => compare(target.version, std) >= 0 && compare(target.version, [2, 0]) <= 0);
        return !!min && compare(project.version, min[1]) >= 0;
      }
      return false;
  }
}

/**
 * Can every one of `frameworks` (the project's) use this package version? True when unknown: no dependency
 * information, a group without framework, or a framework this module cannot read.
 */
export function supportsFrameworks(version: VersionDetails, frameworks: readonly string[]): boolean {
  const groups = version.dependencies;
  if (!groups || groups.length === 0) return true;
  const targets = groups.map(g => (g.group === 'any' ? undefined : parseFramework(g.group)));
  if (targets.includes(undefined)) return true;
  return frameworks.every(name => {
    const project = parseFramework(name);
    return !project || targets.some(t => accepts(project, t!));
  });
}
