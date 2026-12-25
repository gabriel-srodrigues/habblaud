import { describe, expect, it } from 'vitest';
import { agentAccess, agentDefDetailUrl, agentDefKey, agentRunsCommands, parseAgentDefinition, parseAgentFile, parseFrontmatter, splitList } from './agentdefs';

const doc = (frontmatter: string, body = 'Você é um revisor.\nSegredo do prompt: nunca sai daqui.') => `---\n${frontmatter}\n---\n\n${body}\n`;

describe('parseFrontmatter', () => {
  it('lê chave: valor, aspas, lista em linha, lista em itens e texto dobrado', () => {
    const fm = parseFrontmatter(
      doc(['name: "api-reviewer"', 'tools: Read, Grep, Bash(git diff:*, ls)', 'skills: [slf-http-errors, "slf-json-objects"]', 'mcpServers:', '  - github', '  - linear', 'description: >', '  Revisa contratos', '  de API.', '# comentário', 'model: sonnet'].join('\n')),
    )!;
    expect(fm.get('name')).toBe('api-reviewer');
    expect(fm.get('tools')).toBe('Read, Grep, Bash(git diff:*, ls)');
    expect(fm.get('skills')).toEqual(['slf-http-errors', 'slf-json-objects']);
    expect(fm.get('mcpServers')).toEqual(['github', 'linear']);
    expect(fm.get('description')).toBe('Revisa contratos de API.');
    expect(fm.get('model')).toBe('sonnet');
  });

  it('sem frontmatter, ou com ele cortado antes do fecho, devolve null', () => {
    expect(parseFrontmatter('# Só texto')).toBeNull();
    expect(parseFrontmatter('---\nname: x\ndescription: cortado')).toBeNull();
    expect(parseFrontmatter('')).toBeNull();
  });

  it('aceita BOM e fim de linha do Windows', () => {
    expect(parseFrontmatter('\uFEFF---\r\nname: x\r\n---\r\ncorpo')!.get('name')).toBe('x');
  });
});

describe('splitList', () => {
  it('separa por vírgula fora dos parênteses', () => {
    expect(splitList('Read, Bash(git diff:*, ls), "Edit"')).toEqual(['Read', 'Bash(git diff:*, ls)', 'Edit']);
  });
});

describe('acesso do agente', () => {
  it('só leitura quando não tem ferramenta de escrita; sem lista de ferramentas herda todas', () => {
    expect(agentAccess(['Read', 'Grep', 'Bash'])).toBe('read');
    expect(agentAccess(['Read', 'Edit'])).toBe('write');
    expect(agentAccess(['Read', 'Write(docs/**)'])).toBe('write');
    expect(agentAccess(undefined)).toBe('write');
    expect(agentAccess(undefined, ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])).toBe('read');
    expect(agentAccess(['Read', 'Edit'], ['Edit'])).toBe('read');
  });

  it('roda comandos quando tem Bash (ou herda tudo) e ele não está bloqueado', () => {
    expect(agentRunsCommands(['Read', 'Bash(git:*)'])).toBe(true);
    expect(agentRunsCommands(['Read'])).toBe(false);
    expect(agentRunsCommands(undefined)).toBe(true);
    expect(agentRunsCommands(undefined, ['Bash'])).toBe(false);
  });
});

describe('parseAgentDefinition', () => {
  it('devolve só a configuração do frontmatter: o corpo do prompt nunca entra', () => {
    const def = parseAgentDefinition(
      doc('name: backend-developer\ndescription: Implementa backends.\ntools: Read, Grep, Glob, Edit, Write, Bash\nmodel: inherit\nisolation: worktree\nmemory: user\nskills:\n  - liquibase-changeset'),
      'arquivo',
    )!;
    expect(def).toEqual({
      name: 'backend-developer',
      description: 'Implementa backends.',
      tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash'],
      model: 'inherit',
      isolation: 'worktree',
      memory: 'user',
      skills: ['liquibase-changeset'],
      access: 'write',
      runsCommands: true,
    });
    expect(JSON.stringify(def)).not.toContain('Segredo');
  });

  it('sem name usa o nome do arquivo; descrição longa é cortada; sem frontmatter não é agente', () => {
    const def = parseAgentDefinition(doc(`description: ${'x'.repeat(900)}\ntools: Read`), 'revisor')!;
    expect(def.name).toBe('revisor');
    expect(def.description!.length).toBe(400);
    expect(def).toMatchObject({ access: 'read', runsCommands: false });
    expect(parseAgentDefinition('Sem frontmatter', 'x')).toBeNull();
  });
});

describe('parseAgentFile', () => {
  it('devolve todos os campos do cabeçalho, na ordem do arquivo, e o prompt inteiro', () => {
    const file = parseAgentFile(doc('name: api-reviewer\ntools: [Read, Grep]\neffort: high\ncolor: blue', 'Você é um revisor.\n\n---\n\nSegunda parte.'))!;
    expect(file.fields).toEqual([
      { key: 'name', value: 'api-reviewer' },
      { key: 'tools', value: ['Read', 'Grep'] },
      { key: 'effort', value: 'high' },
      { key: 'color', value: 'blue' },
    ]);
    expect(file.prompt).toBe('Você é um revisor.\n\n---\n\nSegunda parte.');
  });

  it('sem prompt devolve texto vazio; sem frontmatter não é agente', () => {
    expect(parseAgentFile('---\nname: x\n---\n')!.prompt).toBe('');
    expect(parseAgentFile('Sem frontmatter')).toBeNull();
  });

  it('a chave e o endereço do detalhe identificam o agente pelo escopo, dono e nome', () => {
    const def = { name: 'da loja', scope: 'project' as const, project: '/Users/fulano/dev/loja' };
    expect(agentDefKey(def)).toBe('project:/Users/fulano/dev/loja:da loja');
    const url = new URL(agentDefDetailUrl(def), 'http://x');
    expect(url.pathname).toBe('/api/agent-defs/detail');
    expect(Object.fromEntries(url.searchParams)).toEqual({ scope: 'project', owner: '/Users/fulano/dev/loja', name: 'da loja' });
  });
});
