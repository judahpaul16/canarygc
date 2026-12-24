import type * as Leaflet from 'leaflet';
import { mapCreditsOpenStore } from '../stores/mapStore';

type AttributionInternals = Leaflet.Control.Attribution & {
  _map: Leaflet.Map | null;
  _container: HTMLElement;
  _credits: HTMLElement;
  _collapse: () => void;
  _update: () => void;
};

export function addCollapsibleAttribution(L: typeof Leaflet, map: Leaflet.Map, toggleLabel: string): void {
  const base = L.Control.Attribution.prototype as unknown as {
    onAdd(this: AttributionInternals, map: Leaflet.Map): HTMLElement;
    onRemove(this: AttributionInternals, map: Leaflet.Map): void;
    _update(this: AttributionInternals): void;
  };

  const Collapsible = L.Control.Attribution.extend({
    onAdd(this: AttributionInternals, target: Leaflet.Map) {
      this._credits = L.DomUtil.create('div', 'attribution-credits');
      const container = base.onAdd.call(this, target);
      const button = L.DomUtil.create('button', 'attribution-toggle', container);
      button.type = 'button';
      button.title = toggleLabel;
      button.setAttribute('aria-label', toggleLabel);
      const setOpen = (open: boolean) => {
        container.classList.toggle('attribution-open', open);
        button.setAttribute('aria-expanded', String(open));
      };
      setOpen(false);
      button.addEventListener('click', () => setOpen(!container.classList.contains('attribution-open')));
      container.prepend(this._credits);
      this._collapse = () => setOpen(false);
      target.on('dragstart', this._collapse);
      return container;
    },
    onRemove(this: AttributionInternals, target: Leaflet.Map) {
      target.off('dragstart', this._collapse);
      base.onRemove.call(this, target);
    },
    _update(this: AttributionInternals) {
      const container = this._container;
      this._container = this._credits;
      base._update.call(this);
      this._container = container;
    }
  }) as unknown as new () => Leaflet.Control.Attribution;

  publishOpenState(new Collapsible().addTo(map).getContainer());
}

export function collapseMaplibreAttribution(mapContainer: HTMLElement): void {
  const control = mapContainer.querySelector<HTMLElement>('.maplibregl-ctrl-attrib');
  if (!control) return;
  control.classList.add('maplibregl-compact');
  control.classList.remove('maplibregl-compact-show');
  control.removeAttribute('open');
  publishOpenState(control);
}

const OPEN_CREDITS = '.attribution-open, .maplibregl-compact-show';

function publishOpenState(control: HTMLElement | undefined): void {
  if (!control) return;
  const publish = () => mapCreditsOpenStore.set(control.matches(OPEN_CREDITS));
  new MutationObserver(publish).observe(control, { attributes: true, attributeFilter: ['class'] });
}

export function closeMapCredits(): void {
  for (const control of document.querySelectorAll(OPEN_CREDITS)) {
    control.querySelector<HTMLElement>('.attribution-toggle, .maplibregl-ctrl-attrib-button')?.click();
  }
}
