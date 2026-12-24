import type { AgentInfo, PlainRisk, RoomInfo } from '../../../shared/types';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setHidden, setText } from './dom';
import { formatDuration } from './format';
import { ICONS } from './icons';
import { codexHookExpired, focusPermission, isQuestionRequest, permissionAgents, plainView } from './permission';
import { tr } from '../../../shared/i18n';

export interface InboxItem {
  agentId: string;
  requestId: string;
  who: string;
  type?: string;
  custom: boolean;
  task?: string;
  room: string;
  ask: boolean;
  summary: string;
  tech?: string;
  risk?: PlainRisk;
  riskText?: string;
  age: string;
  queued: number;
  late: boolean;
}

export function inboxWho(agent: Pick<AgentInfo, 'name' | 'kind' | 'parentId'>, hiddenSubagent: boolean, parentName?: string): string {
  if (hiddenSubagent) return tr('Subagente de {0}', [agent.name]);
  if (agent.kind === 'sub' && parentName) return tr('{0}, chamado por {1}', [agent.name, parentName]);
  return agent.name;
}

export function inboxItems(agents: readonly AgentInfo[], rooms: readonly Pick<RoomInfo, 'id' | 'name'>[], now: number): InboxItem[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  return permissionAgents(agents).map((a) => {
    const p = a.permission!;
    const ask = isQuestionRequest(p);
    const plain = plainView(p);
    const item: InboxItem = {
      agentId: a.id,
      requestId: p.id,
      who: inboxWho(a, !!p.subagent, a.parentId ? byId.get(a.parentId)?.name : undefined),
      custom: !p.subagent && !!a.customAgent,
      room: roomName.get(a.roomId) ?? '',
      ask,
      summary: ask ? (p.questions?.[0]?.question ?? p.text) : (plain?.what ?? `${p.icon} ${p.text}`),
      age: formatDuration(Math.max(0, now - p.createdAt)),
      queued: p.queued ?? 0,
      late: codexHookExpired(p, now),
    };
    const type = p.subagent ?? a.agentType;
    if (type) item.type = type;
    if (a.kind === 'sub' && a.title) item.task = a.title;
    if (!ask && p.title) item.tech = p.title;
    if (plain) {
      item.risk = plain.risk;
      item.riskText = plain.riskText;
    }
    return item;
  });
}

export function inboxButtonLabel(n: number): string {
  if (n === 0) return tr('Pedidos para responder');
  return n === 1 ? tr('Pedidos para responder: 1 esperando') : tr('Pedidos para responder: {0} esperando', [n]);
}

function signature(items: readonly InboxItem[]): string {
  return JSON.stringify(items);
}

export class PermissionInbox implements UiComponent {
  readonly el: HTMLElement;
  readonly button: HTMLButtonElement;
  private readonly badge: HTMLElement;
  private readonly lead: HTMLElement;
  private readonly listEl: HTMLElement;
  private shown = '';

  constructor(private readonly ctx: UiContext) {
    this.badge = h('span', { class: 'ui-deliv-badge', hidden: true, attrs: { 'aria-hidden': 'true' } });
    this.button = iconButton(ICONS.lock, inboxButtonLabel(0), () => this.toggle(), 'ui-btn-inbox');
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.append(this.badge);
    this.button.hidden = true;
    this.lead = h('p', { class: 'ui-deliv-lead' });
    this.listEl = h('ul', { class: 'ui-inbox-list', attrs: { 'aria-label': tr('Pedidos para responder') } });
    this.el = h(
      'div',
      { class: 'ui-popover ui-inbox', role: 'dialog', tabIndex: -1, attrs: { 'aria-label': tr('Pedidos para responder'), id: 'ui-permission-inbox', popover: 'auto' } },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: tr('Pedidos para responder') }), iconButton(ICONS.close, tr('Fechar'), () => this.hide(), 'ui-icon-btn--sm')),
      this.lead,
      this.listEl,
    );
    this.el.addEventListener('toggle', () => {
      this.button.setAttribute('aria-expanded', String(this.isOpen));
      this.button.classList.toggle('is-on', this.isOpen);
      if (this.isOpen) this.render();
    });
  }

  get isOpen(): boolean {
    try {
      return this.el.matches(':popover-open');
    } catch {
      return this.el.classList.contains('is-open');
    }
  }

  render(): void {
    const snap = this.ctx.store.snapshot;
    const items = snap ? inboxItems(snap.agents, snap.rooms, this.ctx.now()) : [];
    const n = items.length;
    setHidden(this.button, n === 0 && !this.isOpen);
    setHidden(this.badge, n === 0);
    setText(this.badge, n > 9 ? '9+' : String(n));
    this.button.setAttribute('aria-label', inboxButtonLabel(n));
    this.button.title = inboxButtonLabel(n);
    this.button.classList.toggle('has-high', items.some((i) => i.risk === 'alto'));
    if (!this.isOpen) return;
    const sig = signature(items);
    if (sig === this.shown) return;
    this.shown = sig;
    setText(
      this.lead,
      n === 0
        ? tr('Nenhum pedido esperando você agora.')
        : tr('Todos os pedidos de permissão e perguntas abertos, do mais antigo ao mais recente. Clique para abrir o cartão e responder.'),
    );
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-request-id]')?.dataset.requestId;
    this.listEl.replaceChildren(...items.map((i) => h('li', {}, this.card(i))));
    if (focused) this.listEl.querySelector<HTMLElement>(`[data-request-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  private card(i: InboxItem): HTMLElement {
    const typeBadge = i.type ? h('span', { class: `ui-inbox__type${i.custom ? ' is-custom' : ''}`, text: i.type }) : null;
    const meta = [i.room, tr('há {0}', [i.age])].filter(Boolean).join(' · ');
    return h(
      'button',
      {
        class: `ui-inbox__item${i.risk === 'alto' ? ' has-alto' : ''}`,
        type: 'button',
        attrs: { 'data-request-id': i.requestId },
        on: {
          click: () => {
            this.hide();
            focusPermission(this.ctx, i.agentId);
          },
        },
      },
      h('span', { class: 'ui-inbox__head' }, h('strong', { class: 'ui-inbox__who', text: i.who }), typeBadge, h('span', { class: 'ui-inbox__meta', text: meta })),
      i.task ? h('span', { class: 'ui-inbox__task', text: tr('Tarefa: {0}', [i.task]) }) : null,
      h(
        'span',
        { class: 'ui-inbox__body' },
        i.riskText ? h('span', { class: `ui-perm__risk is-${i.risk}`, text: i.riskText }) : null,
        i.ask ? h('span', { class: 'ui-inbox__kind', text: tr('Pergunta') }) : null,
        h('span', { class: 'ui-inbox__summary', text: i.summary }),
      ),
      i.tech ? h('code', { class: 'ui-inbox__tech', text: i.tech }) : null,
      i.queued ? h('span', { class: 'ui-inbox__note', text: i.queued === 1 ? tr('+1 pedido deste agente na fila') : tr('+{0} pedidos deste agente na fila', [i.queued]) }) : null,
      i.late ? h('span', { class: 'ui-inbox__note', text: tr('O prazo acabou: este pedido agora só vale no terminal.') }) : null,
    );
  }

  private toggle(): void {
    if (this.isOpen) return this.hide();
    const r = this.button.getBoundingClientRect();
    this.el.style.top = `${Math.round(r.bottom + 8)}px`;
    this.el.style.right = `${Math.max(8, Math.round(innerWidth - r.right - 4))}px`;
    this.shown = '';
    if (typeof this.el.showPopover === 'function') this.el.showPopover();
    else this.el.classList.add('is-open');
    this.render();
  }

  private hide(): void {
    if (typeof this.el.hidePopover === 'function' && this.isOpen) this.el.hidePopover();
    this.el.classList.remove('is-open');
    this.render();
  }
}
