export type AgentScope = 'user' | 'project';
export type AgentAccess = 'read' | 'write';

export interface AgentDefinition {
  name: string;
  scope: AgentScope;
  account?: string;
  project?: string;
  description?: string;
  tools?: string[];
  disallowedTools?: string[];
  model?: string;
  isolation?: string;
  memory?: string;
  skills?: string[];
  access: AgentAccess;
  runsCommands: boolean;
}

export interface AgentUsage {
  runs: number;
  lastDay?: string;
}

export interface AgentDefinitionView extends AgentDefinition {
  usage: AgentUsage;
}

export interface AgentDefsResponse {
  defs: AgentDefinitionView[];
  userScope: boolean;
  projectScope: boolean;
  days: number;
}

export interface AgentDefinitionField {
  key: string;
  value: string | string[];
}

export interface AgentDefinitionDetail {
  name: string;
  scope: AgentScope;
  account?: string;
  project?: string;
  file: string;
  fields: AgentDefinitionField[];
  prompt: string;
  truncated: boolean;
}

export const AGENT_DEF_DETAIL_URL = '/api/agent-defs/detail';

export function agentDefKey(def: Pick<AgentDefinition, 'name' | 'scope' | 'account' | 'project'>): string {
  return `${def.scope}:${def.project ?? def.account ?? ''}:${def.name}`;
}

export function agentDefDetailUrl(def: Pick<AgentDefinition, 'name' | 'scope' | 'account' | 'project'>): string {
  const q = new URLSearchParams({ scope: def.scope, owner: def.project ?? def.account ?? '', name: def.name });
  return `${AGENT_DEF_DETAIL_URL}?${q.toString()}`;
}

export const FRONTMATTER_MAX_BYTES = 32 * 1024;
export const AGENT_FILE_MAX_BYTES = 256 * 1024;
const NAME_MAX = 120;
const DESCRIPTION_MAX = 400;
const LIST_MAX = 60;
const WRITE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const COMMAND_TOOL = 'Bash';

type FrontmatterValue = string | string[];

function unquote(raw: string): string {
  const v = raw.trim();
  const quoted = v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")));
  return quoted ? v.slice(1, -1) : v;
}

export function splitList(raw: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of raw) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map(unquote).filter(Boolean);
}

export function parseFrontmatter(text: string): Map<string, FrontmatterValue> | null {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  const out = new Map<string, FrontmatterValue>();
  let key: string | undefined;
  let scalar = '';
  let items: string[] = [];
  let folded: string[] = [];
  const flush = () => {
    if (key === undefined) return;
    if (items.length) out.set(key, items);
    else if (folded.length) out.set(key, [scalar, ...folded].filter(Boolean).join(' '));
    else out.set(key, scalar);
  };
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '---') {
      flush();
      return out;
    }
    const top = /^([A-Za-z][\w-]*):(?:\s+(.*))?$/.exec(line);
    if (top) {
      flush();
      key = top[1];
      items = [];
      folded = [];
      const value = (top[2] ?? '').trim();
      const inline = /^\[(.*)\]$/.exec(value);
      if (inline) items = splitList(inline[1]);
      scalar = inline || /^[|>][+-]?$/.test(value) ? '' : unquote(value);
      continue;
    }
    if (key === undefined || !line.trim() || line.trimStart().startsWith('#')) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item) items.push(unquote(item[1]));
    else if (/^\s/.test(line)) folded.push(line.trim());
  }
  return null;
}

function toolName(entry: string): string {
  return entry.split('(')[0].trim();
}

export function agentAccess(tools: readonly string[] | undefined, disallowed: readonly string[] = []): AgentAccess {
  const blocked = new Set(disallowed.map(toolName));
  const allowed = tools ? tools.map(toolName) : WRITE_TOOLS;
  return allowed.some((t) => WRITE_TOOLS.includes(t) && !blocked.has(t)) ? 'write' : 'read';
}

export function agentRunsCommands(tools: readonly string[] | undefined, disallowed: readonly string[] = []): boolean {
  if (disallowed.map(toolName).includes(COMMAND_TOOL)) return false;
  return tools ? tools.map(toolName).includes(COMMAND_TOOL) : true;
}

function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function listOf(v: FrontmatterValue | undefined): string[] | undefined {
  if (v === undefined) return undefined;
  const list = (Array.isArray(v) ? v : splitList(v)).map((x) => clip(x.trim(), NAME_MAX)).filter(Boolean);
  return list.length ? list.slice(0, LIST_MAX) : undefined;
}

function textOf(v: FrontmatterValue | undefined, max: number): string | undefined {
  const s = (Array.isArray(v) ? v.join(', ') : v)?.trim();
  return s ? clip(s, max) : undefined;
}

export function parseAgentDefinition(text: string, fallbackName: string): Omit<AgentDefinition, 'scope'> | null {
  const fm = parseFrontmatter(text);
  if (!fm) return null;
  const name = textOf(fm.get('name'), NAME_MAX) ?? clip(fallbackName.trim(), NAME_MAX);
  if (!name) return null;
  const tools = listOf(fm.get('tools'));
  const disallowedTools = listOf(fm.get('disallowedTools'));
  const def: Omit<AgentDefinition, 'scope'> = {
    name,
    access: agentAccess(tools, disallowedTools),
    runsCommands: agentRunsCommands(tools, disallowedTools),
  };
  const description = textOf(fm.get('description'), DESCRIPTION_MAX);
  const model = textOf(fm.get('model'), NAME_MAX);
  const isolation = textOf(fm.get('isolation'), NAME_MAX);
  const memory = textOf(fm.get('memory'), NAME_MAX);
  const skills = listOf(fm.get('skills'));
  if (description) def.description = description;
  if (tools) def.tools = tools;
  if (disallowedTools) def.disallowedTools = disallowedTools;
  if (model) def.model = model;
  if (isolation) def.isolation = isolation;
  if (memory) def.memory = memory;
  if (skills) def.skills = skills;
  return def;
}

export function parseAgentFile(text: string): { fields: AgentDefinitionField[]; prompt: string } | null {
  const fm = parseFrontmatter(text);
  if (!fm) return null;
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  return {
    fields: [...fm].map(([key, value]) => ({ key, value })),
    prompt: lines.slice(end + 1).join('\n').trim(),
  };
}
