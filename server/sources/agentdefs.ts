import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  AGENT_FILE_MAX_BYTES,
  agentDefKey,
  FRONTMATTER_MAX_BYTES,
  parseAgentDefinition,
  parseAgentFile,
  type AgentDefinition,
  type AgentDefinitionDetail,
  type AgentScope,
} from '../../shared/agentdefs';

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

function readStart(path: string, max: number): string {
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(max);
    const read = readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, read).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

interface LocatedDef {
  path: string;
  def: Omit<AgentDefinition, 'scope'>;
}

export class AgentDefsReader {
  private readonly files = new Map<string, CachedFile>();
  private listing: { at: number; value: AgentDefsListing } | null = null;
  private paths = new Map<string, string>();
  private readonly now: () => number;

  constructor(private readonly opts: AgentDefsOptions) {
    this.now = opts.now ?? Date.now;
  }

  list(): AgentDefsListing {
    const now = this.now();
    if (this.listing && now - this.listing.at < AGENT_DEFS_CACHE_MS) return this.listing.value;
    const seen = new Set<string>();
    const defs: AgentDefinition[] = [];
    const paths = new Map<string, string>();
    const add = (def: AgentDefinition, path: string) => {
      defs.push(def);
      const key = agentDefKey(def);
      if (!paths.has(key)) paths.set(key, path);
    };
    let userScope = false;
    for (const account of this.opts.accounts()) {
      const dir = join(account.dir, 'agents');
      if (!isDir(dir)) continue;
      userScope = true;
      for (const { def, path } of this.readDir(dir, seen)) add({ ...def, scope: 'user', account: account.id }, path);
    }
    const projects = this.opts.projects?.();
    for (const root of projects ?? []) {
      for (const { def, path } of this.readDir(join(root, '.claude', 'agents'), seen)) add({ ...def, scope: 'project', project: root }, path);
    }
    for (const path of this.files.keys()) if (!seen.has(path)) this.files.delete(path);
    defs.sort((a, b) => scopeOrder(a.scope) - scopeOrder(b.scope) || a.name.localeCompare(b.name) || (a.project ?? a.account ?? '').localeCompare(b.project ?? b.account ?? ''));
    const value: AgentDefsListing = { defs, userScope, projectScope: projects !== undefined };
    this.listing = { at: now, value };
    this.paths = paths;
    return value;
  }

  detail(scope: AgentScope, owner: string, name: string): AgentDefinitionDetail | null {
    const def = this.list().defs.find((d) => d.scope === scope && (d.project ?? d.account ?? '') === owner && d.name === name);
    const path = def && this.paths.get(agentDefKey(def));
    if (!def || !path) return null;
    try {
      const truncated = statSync(path).size > AGENT_FILE_MAX_BYTES;
      const parsed = parseAgentFile(readStart(path, AGENT_FILE_MAX_BYTES));
      if (!parsed) return null;
      const detail: AgentDefinitionDetail = { name: def.name, scope: def.scope, file: path, fields: parsed.fields, prompt: parsed.prompt, truncated };
      if (def.account) detail.account = def.account;
      if (def.project) detail.project = def.project;
      return detail;
    } catch {
      return null;
    }
  }

  private readDir(dir: string, seen: Set<string>): LocatedDef[] {
    const out: LocatedDef[] = [];
    for (const path of markdownFiles(dir)) {
      const def = this.readFile(path);
      seen.add(path);
      if (def) out.push({ path, def });
    }
    return out;
  }

  private readFile(path: string): Omit<AgentDefinition, 'scope'> | null {
    try {
      const st = statSync(path);
      if (!st.isFile()) return null;
      const hit = this.files.get(path);
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.def;
      const def = parseAgentDefinition(readStart(path, FRONTMATTER_MAX_BYTES), basename(path).replace(/\.md$/i, ''));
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
