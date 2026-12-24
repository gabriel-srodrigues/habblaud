import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { FRONTMATTER_MAX_BYTES, parseAgentDefinition, type AgentDefinition, type AgentScope } from '../../shared/agentdefs';

export interface AgentDefsAccount {
  id: string;
  dir: string;
}

export interface AgentDefsOptions {
  accounts: () => readonly AgentDefsAccount[];
  projects?: () => readonly string[];
  now?: () => number;
}

export interface AgentDefsListing {
  defs: AgentDefinition[];
  userScope: boolean;
  projectScope: boolean;
}

export const AGENT_DEFS_CACHE_MS = 5_000;
const MAX_FILES_PER_DIR = 200;
const MAX_DEPTH = 2;

interface CachedFile {
  mtimeMs: number;
  size: number;
  def: Omit<AgentDefinition, 'scope'> | null;
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function markdownFiles(dir: string, depth = 0, out: string[] = []): string[] {
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return out;
  }
  for (const name of names) {
    if (out.length >= MAX_FILES_PER_DIR) break;
    const path = join(dir, name);
    if (name.toLowerCase().endsWith('.md')) out.push(path);
    else if (depth + 1 < MAX_DEPTH && !name.startsWith('.') && isDir(path)) markdownFiles(path, depth + 1, out);
  }
  return out;
}

function readHead(path: string): string {
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(FRONTMATTER_MAX_BYTES);
    const read = readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, read).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

export class AgentDefsReader {
  private readonly files = new Map<string, CachedFile>();
  private listing: { at: number; value: AgentDefsListing } | null = null;
  private readonly now: () => number;

  constructor(private readonly opts: AgentDefsOptions) {
    this.now = opts.now ?? Date.now;
  }

  list(): AgentDefsListing {
    const now = this.now();
    if (this.listing && now - this.listing.at < AGENT_DEFS_CACHE_MS) return this.listing.value;
    const seen = new Set<string>();
    const defs: AgentDefinition[] = [];
    let userScope = false;
    for (const account of this.opts.accounts()) {
      const dir = join(account.dir, 'agents');
      if (!isDir(dir)) continue;
      userScope = true;
      for (const def of this.readDir(dir, seen)) defs.push({ ...def, scope: 'user', account: account.id });
    }
    const projects = this.opts.projects?.();
    for (const root of projects ?? []) {
      for (const def of this.readDir(join(root, '.claude', 'agents'), seen)) defs.push({ ...def, scope: 'project', project: root });
    }
    for (const path of this.files.keys()) if (!seen.has(path)) this.files.delete(path);
    defs.sort((a, b) => scopeOrder(a.scope) - scopeOrder(b.scope) || a.name.localeCompare(b.name) || (a.project ?? a.account ?? '').localeCompare(b.project ?? b.account ?? ''));
    const value: AgentDefsListing = { defs, userScope, projectScope: projects !== undefined };
    this.listing = { at: now, value };
    return value;
  }

  private readDir(dir: string, seen: Set<string>): Array<Omit<AgentDefinition, 'scope'>> {
    const out: Array<Omit<AgentDefinition, 'scope'>> = [];
    for (const path of markdownFiles(dir)) {
      const def = this.readFile(path);
      seen.add(path);
      if (def) out.push(def);
    }
    return out;
  }

  private readFile(path: string): Omit<AgentDefinition, 'scope'> | null {
    try {
      const st = statSync(path);
      if (!st.isFile()) return null;
      const hit = this.files.get(path);
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.def;
      const def = parseAgentDefinition(readHead(path), basename(path).replace(/\.md$/i, ''));
      this.files.set(path, { mtimeMs: st.mtimeMs, size: st.size, def });
      return def;
    } catch {
      return null;
    }
  }
}

function scopeOrder(scope: AgentScope): number {
  return scope === 'user' ? 0 : 1;
}
