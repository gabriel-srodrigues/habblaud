import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAgentDefsRoute, USAGE_CACHE_MS } from '../http/agentdefs';
import { tempDir } from '../test/fixtures';
import { AGENT_DEFS_CACHE_MS, AgentDefsReader } from './agentdefs';

const agentFile = (name: string, extra = 'tools: Read, Grep') => `---\nname: ${name}\ndescription: Faz ${name}.\n${extra}\n---\n\nPrompt privado de ${name}.\n`;

describe('AgentDefsReader', () => {
  let tmp: ReturnType<typeof tempDir>;
  let clock: number;
  let account: string;
  let project: string;
  const write = (dir: string, file: string, text: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const reader = (withProjects = true) =>
    new AgentDefsReader({ accounts: () => [{ id: '.claude', dir: account }], projects: withProjects ? () => [project] : undefined, now: () => clock });

  beforeEach(() => {
    tmp = tempDir();
    clock = 1_000_000;
    account = join(tmp.dir, '.claude');
    project = join(tmp.dir, 'loja');
    mkdirSync(account, { recursive: true });
    mkdirSync(project, { recursive: true });
  });
  afterEach(() => tmp.cleanup());

  it('lê os agentes da conta e os do projeto, cada um com o seu escopo, sem o corpo do prompt', () => {
    write(join(account, 'agents'), 'backend-developer.md', agentFile('backend-developer', 'tools: Read, Edit, Bash\nisolation: worktree'));
    write(join(account, 'agents', 'revisores'), 'api.md', agentFile('api-contract-reviewer'));
    write(join(account, 'agents'), 'LEIAME.txt', 'não é agente');
    write(join(account, 'agents'), 'rascunho.md', '# sem frontmatter');
    write(join(project, '.claude', 'agents'), 'da-loja.md', agentFile('da-loja'));
    const listing = reader().list();
    expect(listing).toMatchObject({ userScope: true, projectScope: true });
    expect(listing.defs.map((d) => [d.name, d.scope, d.account ?? d.project, d.access])).toEqual([
      ['api-contract-reviewer', 'user', '.claude', 'read'],
      ['backend-developer', 'user', '.claude', 'write'],
      ['da-loja', 'project', project, 'read'],
    ]);
    expect(JSON.stringify(listing)).not.toContain('Prompt privado');
  });

  it('detalhe: a configuração completa e o prompt só de um agente da lista, pelo escopo, dono e nome', () => {
    write(join(account, 'agents'), 'backend-developer.md', agentFile('backend-developer', 'tools: Read, Edit, Bash\neffort: high'));
    write(join(project, '.claude', 'agents'), 'da-loja.md', agentFile('da-loja'));
    const r = reader();
    expect(r.detail('user', '.claude', 'backend-developer')).toEqual({
      name: 'backend-developer',
      scope: 'user',
      account: '.claude',
      file: join(account, 'agents', 'backend-developer.md'),
      fields: [
        { key: 'name', value: 'backend-developer' },
        { key: 'description', value: 'Faz backend-developer.' },
        { key: 'tools', value: 'Read, Edit, Bash' },
        { key: 'effort', value: 'high' },
      ],
      prompt: 'Prompt privado de backend-developer.',
      truncated: false,
    });
    expect(r.detail('project', project, 'da-loja')).toMatchObject({ project, prompt: 'Prompt privado de da-loja.' });
    expect(r.detail('user', '.claude', 'da-loja')).toBeNull();
    expect(r.detail('user', '.claude', '../../segredo')).toBeNull();
  });

  it('sem a pasta agents/ da conta (Docker sem a montagem) e sem projetos: nada, e diz que não alcança', () => {
    expect(reader(false).list()).toEqual({ defs: [], userScope: false, projectScope: false });
  });

  it('relê o arquivo que mudou depois do intervalo do cache; o apagado some', () => {
    const dir = join(account, 'agents');
    write(dir, 'a.md', agentFile('primeiro'));
    const r = reader();
    expect(r.list().defs.map((d) => d.name)).toEqual(['primeiro']);
    write(dir, 'a.md', agentFile('segundo-nome'));
    utimesSync(join(dir, 'a.md'), new Date(2_000_000), new Date(2_000_000));
    expect(r.list().defs.map((d) => d.name)).toEqual(['primeiro']);
    clock += AGENT_DEFS_CACHE_MS;
    expect(r.list().defs.map((d) => d.name)).toEqual(['segundo-nome']);
    write(dir, 'a.md', '# virou rascunho, sem frontmatter nenhum');
    clock += AGENT_DEFS_CACHE_MS;
    expect(r.list().defs).toEqual([]);
  });
});

describe('rota dos agentes cadastrados', () => {
  it('junta o uso por tipo; quem nunca rodou fica com zero; o uso é guardado por um minuto', () => {
    const tmp = tempDir();
    try {
      const dir = join(tmp.dir, 'agents');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'a.md'), agentFile('backend-developer'));
      writeFileSync(join(dir, 'b.md'), agentFile('nunca-rodou'));
      let clock = 0;
      let calls = 0;
      const route = createAgentDefsRoute({
        reader: new AgentDefsReader({ accounts: () => [{ id: '.claude', dir: tmp.dir }], now: () => clock }),
        usage: () => {
          calls++;
          return new Map([['backend-developer', { runs: 3, lastDay: '2026-12-24' }]]);
        },
        now: () => clock,
      });
      const res = route();
      expect(res).toMatchObject({ userScope: true, projectScope: false, days: 30 });
      expect(res.defs.map((d) => [d.name, d.usage])).toEqual([
        ['backend-developer', { runs: 3, lastDay: '2026-12-24' }],
        ['nunca-rodou', { runs: 0 }],
      ]);
      route();
      expect(calls).toBe(1);
      clock += USAGE_CACHE_MS;
      route();
      expect(calls).toBe(2);
    } finally {
      tmp.cleanup();
    }
  });
});
