import { RETENTION_DAYS } from '../../shared/daystats';
import type { AgentDefsResponse, AgentUsage } from '../../shared/agentdefs';
import type { AgentDefsReader } from '../sources/agentdefs';

export interface AgentDefsRouteDeps {
  reader: AgentDefsReader;
  usage?: () => ReadonlyMap<string, AgentUsage>;
  now?: () => number;
}

export const USAGE_CACHE_MS = 60_000;

export function createAgentDefsRoute(deps: AgentDefsRouteDeps): () => AgentDefsResponse {
  const now = deps.now ?? Date.now;
  let cached: { at: number; usage: ReadonlyMap<string, AgentUsage> } | null = null;
  const usageNow = (): ReadonlyMap<string, AgentUsage> => {
    if (!deps.usage) return new Map();
    if (!cached || now() - cached.at >= USAGE_CACHE_MS) cached = { at: now(), usage: deps.usage() };
    return cached.usage;
  };
  return () => {
    const listing = deps.reader.list();
    const usage = usageNow();
    return {
      defs: listing.defs.map((def) => ({ ...def, usage: { ...(usage.get(def.name) ?? { runs: 0 }) } })),
      userScope: listing.userScope,
      projectScope: listing.projectScope,
      days: RETENTION_DAYS,
    };
  };
}
