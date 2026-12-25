import { describe, expect, it } from 'vitest';
import { adrDocUrl, adrTitle, isAdrAnnex, sortAdrs } from './adrs';

describe('ADRs', () => {
  it('título: o primeiro cabeçalho de nível 1, sem escapes nem ênfase; sem cabeçalho, o nome do arquivo', () => {
    expect(adrTitle('# SLF/005 \\- Padronização do **board**\n\ntexto', 'x')).toBe('SLF/005 - Padronização do board');
    expect(adrTitle('| ID | SLF/001 |\n\n## Contexto', 'SLF-001 - Erros HTTP')).toBe('SLF-001 - Erros HTTP');
    expect(adrTitle(`# ${'x'.repeat(400)}`, 'y').length).toBe(160);
  });

  it('ordem: pelo código, a ADR antes dos anexos dela, os anexos pelo nome', () => {
    const doc = (id: string) => ({ id, annex: isAdrAnnex(id) });
    const ids = ['SLF-005 - Anexo B - UI Spec', 'SLF-010 - Outra', 'SLF-005 - Padronização do board', 'SLF-005 - Anexo A - Modelo', 'SLF-002 - Nomes'];
    expect(sortAdrs(ids.map(doc)).map((d) => d.id)).toEqual([
      'SLF-002 - Nomes',
      'SLF-005 - Padronização do board',
      'SLF-005 - Anexo A - Modelo',
      'SLF-005 - Anexo B - UI Spec',
      'SLF-010 - Outra',
    ]);
  });

  it('o endereço do documento leva o id codificado', () => {
    const url = new URL(adrDocUrl('SLF-005 - Anexo A & B'), 'http://x');
    expect(url.pathname).toBe('/api/adrs/doc');
    expect(url.searchParams.get('id')).toBe('SLF-005 - Anexo A & B');
  });
});
