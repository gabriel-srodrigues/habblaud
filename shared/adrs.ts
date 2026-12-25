export interface AdrDoc {
  id: string;
  title: string;
  annex: boolean;
}

export interface AdrListResponse {
  configured: boolean;
  docs: AdrDoc[];
}

export interface AdrDocResponse extends AdrDoc {
  text: string;
  truncated: boolean;
}

export const ADRS_URL = '/api/adrs';
export const ADR_DOC_URL = '/api/adrs/doc';
export const ADR_FILE_MAX_BYTES = 512 * 1024;
const TITLE_MAX = 160;
const ANNEX_RE = /\banexo\b/i;

export function adrDocUrl(id: string): string {
  return `${ADR_DOC_URL}?${new URLSearchParams({ id }).toString()}`;
}

export function adrTitle(text: string, fallback: string): string {
  const heading = /^\s{0,3}#\s+(.+?)\s*#*\s*$/m.exec(text)?.[1] ?? '';
  const plain = heading
    .replace(/\\([\\`*_{}[\]()#+\-.!|~<>])/g, '$1')
    .replace(/[*_`]/g, '')
    .trim();
  const title = plain || fallback.trim();
  return title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title;
}

function adrCode(id: string): string {
  return /^[A-Za-z]+[-/ ]?\d+/.exec(id)?.[0].toLowerCase() ?? id.toLowerCase();
}

export function isAdrAnnex(id: string): boolean {
  return ANNEX_RE.test(id);
}

export function sortAdrs<T extends Pick<AdrDoc, 'id' | 'annex'>>(docs: readonly T[]): T[] {
  return [...docs].sort(
    (a, b) =>
      adrCode(a.id).localeCompare(adrCode(b.id), undefined, { numeric: true }) ||
      Number(a.annex) - Number(b.annex) ||
      a.id.localeCompare(b.id, undefined, { numeric: true }),
  );
}
