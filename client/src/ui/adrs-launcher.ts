import { tr } from '../../../shared/i18n';
import type { AdrPanel } from './adrs';
import { access } from '../net/access';
import type { UiComponent, UiContext } from './context';
import { iconButton, setHidden } from './dom';

const ADR_ICON =
  '<svg class="ui-px-icon" width="20" height="20" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true" focusable="false">' +
  '<path fill="currentColor" d="M2 0h5v1h1v1h1v8H2zM3 1v8h5V3H6V1zM4 4h3v1H4zM4 6h3v1H4z"/></svg>';

export class AdrLauncher implements UiComponent {
  readonly button: HTMLButtonElement;
  private panel: AdrPanel | null = null;
  private loading: Promise<AdrPanel> | null = null;

  constructor(
    private readonly ctx: UiContext,
    private readonly mount: (el: HTMLElement) => void,
  ) {
    this.button = iconButton(ADR_ICON, tr('ADRs: as decisões de arquitetura'), () => this.toggle());
    this.button.setAttribute('aria-haspopup', 'dialog');
    setHidden(this.button, true);
  }

  toggle(): void {
    if (this.panel) this.panel.toggle();
    else
      void this.load()
        .then((p) => p.open())
        .catch(() => this.ctx.loadFailed(tr('Não foi possível abrir as ADRs.')));
  }

  render(): void {
    const { store } = this.ctx;
    setHidden(this.button, !(store.snapshot?.meta.adrs && !access().remote && !store.mock && !store.replaying));
  }

  private load(): Promise<AdrPanel> {
    this.loading ??= import('./adrs').then((m) => {
      const panel = new m.AdrPanel(this.ctx, this.button);
      this.mount(panel.el);
      this.panel = panel;
      return panel;
    });
    this.loading.catch(() => (this.loading = null));
    return this.loading;
  }
}
