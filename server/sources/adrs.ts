import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ADR_FILE_MAX_BYTES, adrTitle, isAdrAnnex, sortAdrs, type AdrDoc, type AdrDocResponse, type AdrListResponse } from '../../shared/adrs';

export const ADRS_CACHE_MS = 5_000;
const MAX_FILES = 300;
const TITLE_BYTES = 8 * 1024;

interface CachedTitle {
  mtimeMs: number;
  size: number;
  title: string;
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

export class AdrReader {
  private readonly titles = new Map<string, CachedTitle>();
  private listing: { at: number; docs: AdrDoc[] } | null = null;
  private files = new Map<string, string>();

  constructor(
    private readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {}

  list(): AdrListResponse {
    return { configured: true, docs: this.docs() };
  }

  read(id: string): AdrDocResponse | null {
    const doc = this.docs().find((d) => d.id === id);
    if (!doc) return null;
    try {
      const path = join(this.dir, this.files.get(doc.id) ?? '');
      const truncated = statSync(path).size > ADR_FILE_MAX_BYTES;
      return { ...doc, text: readStart(path, ADR_FILE_MAX_BYTES), truncated };
    } catch {
      return null;
    }
  }

  private docs(): AdrDoc[] {
    const now = this.now();
    if (this.listing && now - this.listing.at < ADRS_CACHE_MS) return this.listing.docs;
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((n) => /\.md$/i.test(n) && !n.startsWith('.'));
    } catch {
      names = [];
    }
    const docs: AdrDoc[] = [];
    const files = new Map<string, string>();
    const seen = new Set<string>();
    for (const name of names.sort().slice(0, MAX_FILES)) {
      const id = name.replace(/\.md$/i, '');
      const title = this.titleOf(join(this.dir, name), id);
      seen.add(name);
      if (title === null || files.has(id)) continue;
      files.set(id, name);
      docs.push({ id, title, annex: isAdrAnnex(id) });
    }
    for (const name of this.titles.keys()) if (!seen.has(name.split('/').pop() ?? '')) this.titles.delete(name);
    const sorted = sortAdrs(docs);
    this.files = files;
    this.listing = { at: now, docs: sorted };
    return sorted;
  }

  private titleOf(path: string, fallback: string): string | null {
    try {
      const st = statSync(path);
      if (!st.isFile()) return null;
      const hit = this.titles.get(path);
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.title;
      const title = adrTitle(readStart(path, TITLE_BYTES), fallback);
      this.titles.set(path, { mtimeMs: st.mtimeMs, size: st.size, title });
      return title;
    } catch {
      return null;
    }
  }
}
