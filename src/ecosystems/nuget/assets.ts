/* project.assets.json (written by the restore): the dependency graph `dotnet list package` does not give. Pure. */

import * as path from 'node:path';
import type { ProjectData } from '../../ecosystem.ts';
import { nugetRules } from './rules.ts';

interface TargetEntry {
  type?: string;
  dependencies?: Record<string, string>;
}

interface Assets {
  /** Framework (or framework/RID) → "Id/Version" → entry. */
  targets?: Record<string, Record<string, TargetEntry>>;
  libraries?: Record<string, { type?: string; path?: string }>;
  project?: {
    restore?: { projectPath?: string; frameworks?: Record<string, { projectReferences?: Record<string, unknown> }> };
    frameworks?: Record<string, { dependencies?: Record<string, unknown> }>;
  };
}

const key = nugetRules.normalizeId;
const idOf = (entry: string) => entry.slice(0, entry.lastIndexOf('/'));
const samePath = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * Fills `via` on the transitive packages: the package references, and the referenced projects (as their file
 * name, `Lib.csproj`), whose dependencies pull each of them in, across every framework.
 */
export function applyAssets(data: ProjectData, json: string): void {
  const assets = JSON.parse(json) as Assets;
  const projectPath = assets.project?.restore?.projectPath;
  const direct = new Set(Object.values(assets.project?.frameworks ?? {}).flatMap(f => Object.keys(f.dependencies ?? {}).map(key)));
  const references = Object.values(assets.project?.restore?.frameworks ?? {}).flatMap(f => Object.keys(f.projectReferences ?? {}));
  /** Label of a library that is a direct project reference, by normalized id. */
  const projects = new Map<string, string>();
  for (const [entry, lib] of Object.entries(assets.libraries ?? {})) {
    const file = lib.path && projectPath ? path.resolve(path.dirname(projectPath), lib.path) : undefined;
    if (lib.type === 'project' && file && references.some(r => samePath(r, file))) projects.set(key(idOf(entry)), path.basename(file));
  }

  const via = new Map<string, Set<string>>();
  // RID-specific targets (net10.0/win-x64) repeat the graph of their framework.
  for (const [name, target] of Object.entries(assets.targets ?? {})) {
    if (name.includes('/')) continue;
    const graph = new Map<string, string[]>();
    for (const [entry, e] of Object.entries(target)) graph.set(key(idOf(entry)), Object.keys(e.dependencies ?? {}).map(key));
    for (const root of graph.keys()) {
      const label = direct.has(root) ? data.packages.get(root)?.id : projects.get(root);
      if (!label) continue;
      const seen = new Set([root]);
      const queue = [...(graph.get(root) ?? [])];
      for (let dep = queue.shift(); dep !== undefined; dep = queue.shift()) {
        if (seen.has(dep)) continue;
        seen.add(dep);
        let set = via.get(dep);
        if (!set) via.set(dep, (set = new Set()));
        set.add(label);
        queue.push(...(graph.get(dep) ?? []));
      }
    }
  }
  for (const [id, labels] of via) {
    const pkg = data.packages.get(id);
    if (pkg && !pkg.isDirect) pkg.via = [...labels].sort((a, b) => a.localeCompare(b));
  }
}
