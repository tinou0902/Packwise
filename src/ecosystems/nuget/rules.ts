import type { PackageRules } from '../../ecosystem.ts';
import { compareVersions, isPrerelease } from '../semver.ts';
import { supportsFrameworks } from './frameworks.ts';

/** NuGet ids are case-insensitive; versions follow (simplified) SemVer 2.0 and target frameworks. */
export const nugetRules: PackageRules = {
  normalizeId: id => id.toLowerCase(),
  compareVersions,
  isPrerelease,
  supports: supportsFrameworks,
};
