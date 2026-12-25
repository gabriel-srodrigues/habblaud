import { describe, expect, it } from 'vitest';
import type { AgentInfo, PermissionRequestInfo } from '../../../shared/types';
import { inboxButtonLabel, inboxItems, inboxWho } from './permission-inbox';

const NOW = 1_000_000;
const rooms = [
  { id: '/p/loja', name: 'loja' },
  { id: '/p/api', name: 'api' },
];

function perm(p: Partial<PermissionRequestInfo> = {}): PermissionRequestInfo {
  return { id: 'r1', tool: 'Bash', title: 'Bash(npm test)', text: 'Rodando os testes', icon: '🧪', createdAt: NOW - 90_000, expiresAt: NOW + 600_000, ...p } as PermissionRequestInfo;
}

function agent(p: Partial<AgentInfo>): AgentInfo {
  return { id: 'a', kind: 'main', roomId: '/p/loja', name: 'Ana', status: 'waiting', recent: [], tasks: [], ...p } as AgentInfo;
}

describe('caixa de pedidos', () => {
  it('junta os pedidos de todas as salas, do mais antigo ao mais recente', () => {
    const items = inboxItems(
      [
        agent({ id: 'novo', name: 'Bia', roomId: '/p/api', permission: perm({ id: 'r2', createdAt: NOW - 5_000 }) }),
        agent({ id: 'sem', name: 'Caio' }),
        agent({ id: 'velho', permission: perm({ queued: 2 }) }),
        agent({ id: 'fora', status: 'offline', permission: perm({ id: 'r9' }) }),
      ],
      rooms,
      NOW,
    );
    expect(items.map((i) => [i.agentId, i.requestId, i.room, i.age, i.queued])).toEqual([
      ['velho', 'r1', 'loja', '1 min', 2],
      ['novo', 'r2', 'api', '5 s', 0],
    ]);
    expect(items[0]).toMatchObject({ who: 'Ana', ask: false, summary: '🧪 Rodando os testes', tech: 'Bash(npm test)', late: false });
    expect(items[0].type).toBeUndefined();
  });

  it('subagente: tipo, quem chamou e a tarefa; explicação e risco quando o pedido traz', () => {
    const [item] = inboxItems(
      [
        agent({ id: 'main', name: 'Ana' }),
        agent({
          id: 'main:sub',
          kind: 'sub',
          parentId: 'main',
          name: 'Leo',
          agentType: 'backend-developer',
          customAgent: true,
          title: 'Criar o endpoint de pedidos',
          permission: perm({ plain: { what: 'O agente quer apagar a pasta dist.', risk: 'alto' } }),
        }),
      ],
      rooms,
      NOW,
    );
    expect(item).toMatchObject({
      who: 'Leo, chamado por Ana',
      type: 'backend-developer',
      custom: true,
      task: 'Criar o endpoint de pedidos',
      summary: 'O agente quer apagar a pasta dist.',
      risk: 'alto',
      riskText: 'Risco alto',
    });
  });

  it('subagente que o escritório ainda não mostra: o pedido fica com o principal, com o tipo dele', () => {
    const [item] = inboxItems([agent({ agentType: 'orquestrador', customAgent: true, permission: perm({ subagent: 'Explore' }) })], rooms, NOW);
    expect(item).toMatchObject({ who: 'Subagente de Ana', type: 'Explore', custom: false });
    expect(inboxWho({ name: 'Leo', kind: 'sub', parentId: 'x' }, false)).toBe('Leo');
  });

  it('pergunta: mostra a primeira pergunta, sem título técnico nem risco', () => {
    const [item] = inboxItems(
      [agent({ permission: perm({ tool: 'AskUserQuestion', title: 'AskUserQuestion', questions: [{ index: 0, question: 'Qual banco usar?', options: [{ index: 0, label: 'Postgres' }] }] }) })],
      rooms,
      NOW,
    );
    expect(item).toMatchObject({ ask: true, summary: 'Qual banco usar?' });
    expect(item.tech).toBeUndefined();
    expect(item.risk).toBeUndefined();
  });

  it('pedido do hook do Codex com o prazo vencido fica marcado', () => {
    const [item] = inboxItems([agent({ provider: 'codex', permission: perm({ provider: 'codex', expiresAt: NOW - 1 }) })], rooms, NOW);
    expect(item.late).toBe(true);
  });

  it('rótulo do botão', () => {
    expect(inboxButtonLabel(0)).toBe('Pedidos para responder');
    expect(inboxButtonLabel(1)).toBe('Pedidos para responder: 1 esperando');
    expect(inboxButtonLabel(4)).toBe('Pedidos para responder: 4 esperando');
  });
});
