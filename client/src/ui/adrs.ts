import { adrDocUrl, ADRS_URL, type AdrDoc, type AdrDocResponse, type AdrListResponse } from '../../../shared/adrs';
import { tr } from '../../../shared/i18n';
import type { UiContext } from './context';
import { h, iconButton } from './dom';
import { ICONS } from './icons';
import { renderMarkdown } from './markdown';

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' });
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? tr('erro {0}', [res.status]));
  return body;
}

export class AdrPanel {
  readonly el: HTMLDialogElement;
  private readonly list: HTMLElement;
  private readonly reader: HTMLElement;
  private docs: AdrDoc[] = [];
  private current: string | null = null;
  private seq = 0;
  private opener: HTMLElement | null = null;

  constructor(
    private readonly ctx: UiContext,
    private readonly button: HTMLElement,
  ) {
    this.list = h('nav', { class: 'ui-adr__list', attrs: { 'aria-label': tr('Documentos') } });
    this.reader = h('article', { class: 'ui-adr__reader ui-md', tabIndex: 0, attrs: { 'aria-live': 'polite' } });
    this.el = h(
      'dialog',
      { class: 'ui-dialog ui-adr', attrs: { 'aria-labelledby': 'ui-adr-title' } },
      h('div', { class: 'ui-dialog__head' }, h('h2', { text: tr('ADRs'), attrs: { id: 'ui-adr-title' } }), iconButton(ICONS.close, tr('Fechar (Esc)'), () => this.close(), 'ui-icon-btn--sm')),
      h('div', { class: 'ui-adr__body' }, this.list, this.reader),
    );
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
    this.el.addEventListener('close', () => this.onClosed());
  }

  open(): void {
    if (this.el.open) return;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.el.showModal();
    this.button.setAttribute('aria-expanded', 'true');
    void this.loadList();
  }

  close(): void {
    if (this.el.open) this.el.close();
  }

  toggle(): void {
    if (this.el.open) this.close();
    else this.open();
  }

  private onClosed(): void {
    this.seq++;
    this.button.setAttribute('aria-expanded', 'false');
    if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
    this.opener = null;
  }

  private message(text: string, alert = false): void {
    this.reader.replaceChildren(h('p', { class: alert ? 'ui-adr__error' : 'ui-adr__muted', role: alert ? 'alert' : undefined, text }));
  }

  private async loadList(): Promise<void> {
    const seq = ++this.seq;
    if (!this.docs.length) this.message(tr('Carregando os documentos…'));
    try {
      const res = await getJson<AdrListResponse>(ADRS_URL);
      if (seq !== this.seq) return;
      this.docs = res.docs;
      if (!res.configured) {
        this.renderList();
        this.message(tr('Nenhuma pasta de ADRs configurada. Defina HABBLAUD_ADR_DIR com a pasta dos arquivos .md e reinicie o Habblaud.'));
        return;
      }
      if (!this.docs.length) {
        this.renderList();
        this.message(tr('A pasta das ADRs não tem nenhum arquivo .md.'));
        return;
      }
      const keep = this.docs.some((d) => d.id === this.current) ? this.current! : this.docs[0].id;
      this.current = null;
      void this.show(keep);
    } catch (err) {
      if (seq !== this.seq) return;
      this.message(tr('Não foi possível carregar a lista de ADRs: {0}', [err instanceof Error ? err.message : String(err)]), true);
      this.ctx.announce(tr('Não foi possível carregar a lista de ADRs.'));
    }
  }

  private renderList(): void {
    this.list.replaceChildren(
      ...this.docs.map((d) =>
        h('button', {
          class: `ui-adr__item${d.annex ? ' is-annex' : ''}${d.id === this.current ? ' is-current' : ''}`,
          type: 'button',
          text: d.title,
          title: d.id,
          attrs: { 'aria-current': d.id === this.current ? 'page' : undefined },
          on: { click: () => void this.show(d.id) },
        }),
      ),
    );
  }

  private async show(id: string): Promise<void> {
    if (id === this.current) return;
    const seq = ++this.seq;
    this.current = id;
    this.renderList();
    this.message(tr('Carregando o documento…'));
    try {
      const doc = await getJson<AdrDocResponse>(adrDocUrl(id));
      if (seq !== this.seq) return;
      this.reader.replaceChildren(renderMarkdown(doc.text));
      if (doc.truncated) this.reader.append(h('p', { class: 'ui-adr__muted', text: tr('O arquivo é grande demais: o texto aparece cortado.') }));
      this.reader.scrollTop = 0;
    } catch (err) {
      if (seq !== this.seq) return;
      this.message(tr('Não foi possível carregar este documento: {0}', [err instanceof Error ? err.message : String(err)]), true);
    }
  }
}
