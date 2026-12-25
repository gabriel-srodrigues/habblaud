import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../test/fixtures';
import { ADRS_CACHE_MS, AdrReader } from './adrs';

describe('AdrReader', () => {
  let tmp: ReturnType<typeof tempDir>;
  let clock: number;
  let dir: string;

  beforeEach(() => {
    tmp = tempDir();
    clock = 1_000_000;
    dir = join(tmp.dir, 'ADR');
    mkdirSync(join(dir, 'rascunhos'), { recursive: true });
    writeFileSync(join(dir, 'SLF-001 - Erros HTTP.md'), '# SLF/001 \\- Erros HTTP\n\nTexto da 001.\n');
    writeFileSync(join(dir, 'SLF-005 - Anexo A - Modelo.md'), '# SLF/005 \\- Anexo A\n');
    writeFileSync(join(dir, 'SLF-005 - Padronização.md'), '# SLF/005 \\- Padronização\n');
    writeFileSync(join(dir, 'notas.txt'), 'não é documento');
    writeFileSync(join(dir, `${'SLF-002 - Convenções'.normalize('NFD')}.MD`), '# SLF/002 \\- Convenções\n');
    writeFileSync(join(dir, 'rascunhos', 'fora.md'), '# Fora');
    writeFileSync(join(tmp.dir, 'segredo.md'), '# Segredo');
  });
  afterEach(() => tmp.cleanup());

  it('lista só os .md da pasta, com o título do cabeçalho e os anexos depois da ADR', () => {
    expect(new AdrReader(dir, () => clock).list()).toEqual({
      configured: true,
      docs: [
        { id: 'SLF-001 - Erros HTTP', title: 'SLF/001 - Erros HTTP', annex: false },
        { id: 'SLF-002 - Convenções'.normalize('NFD'), title: 'SLF/002 - Convenções', annex: false },
        { id: 'SLF-005 - Padronização', title: 'SLF/005 - Padronização', annex: false },
        { id: 'SLF-005 - Anexo A - Modelo', title: 'SLF/005 - Anexo A', annex: true },
      ],
    });
  });

  it('lê só documento que está na lista: nada fora da pasta, nem subpasta', () => {
    const r = new AdrReader(dir, () => clock);
    expect(r.read('SLF-001 - Erros HTTP')).toMatchObject({ title: 'SLF/001 - Erros HTTP', text: '# SLF/001 \\- Erros HTTP\n\nTexto da 001.\n', truncated: false });
    expect(r.read('SLF-002 - Convenções'.normalize('NFD'))).toMatchObject({ text: '# SLF/002 \\- Convenções\n' });
    expect(r.read('../segredo')).toBeNull();
    expect(r.read('rascunhos/fora')).toBeNull();
    expect(r.read('notas')).toBeNull();
  });

  it('o arquivo novo aparece depois do intervalo do cache; pasta que não existe dá lista vazia', () => {
    const r = new AdrReader(dir, () => clock);
    expect(r.list().docs).toHaveLength(4);
    writeFileSync(join(dir, 'SLF-006 - Nova.md'), '# SLF/006 \\- Nova\n');
    expect(r.list().docs).toHaveLength(4);
    clock += ADRS_CACHE_MS;
    expect(r.list().docs.map((d) => d.id)).toContain('SLF-006 - Nova');
    expect(new AdrReader(join(tmp.dir, 'nao-existe')).list()).toEqual({ configured: true, docs: [] });
  });
});
