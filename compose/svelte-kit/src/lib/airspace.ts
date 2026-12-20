import type { AirspaceZone } from './safety';
import { cleanTfrDescription, notamDetailLine, type Notam } from './notams';
import { m } from '#lib/paraglide/messages.js';

export const AIRSPACE_RESTRICTED_COLOR = '#f24e4e';
export const AIRSPACE_CONTROLLED_COLOR = '#e7b908';

// Distinct hues per class so overlapping controlled airspace stays legible;
// restricted and prohibited areas are always red, special-use is orange.
const CLASS_COLORS: [RegExp, string][] = [
  [/CLASS B\b/, '#2f6fed'],
  [/CLASS C\b/, '#d64bd6'],
  [/CLASS D\b/, '#17b6c4'],
  [/CLASS E\b/, '#e7b908'],
  [/CLASS A\b/, '#9b6ef5']
];

export function airspaceColor(zone: AirspaceZone): string {
  if (zone.restricted) return AIRSPACE_RESTRICTED_COLOR;
  const type = (zone.type ?? '').toUpperCase();
  if (/MOA|MILITARY|WARNING|ALERT/.test(type)) return '#f97316';
  for (const [pattern, color] of CLASS_COLORS) {
    if (pattern.test(type)) return color;
  }
  return AIRSPACE_CONTROLLED_COLOR;
}

function airspaceKind(zone: AirspaceZone): string {
  return zone.type ?? (zone.restricted ? m.as_restricted_airspace() : m.as_controlled_airspace());
}

function airspaceImplication(zone: AirspaceZone): string {
  if (zone.regime === 'eu') {
    if (zone.restricted) {
      return m.as_impl_eu_restricted();
    }
    return m.as_impl_eu_controlled();
  }
  if (zone.restricted) return m.as_impl_restricted();
  if (/moa|military|warning|alert/i.test(zone.type ?? '')) {
    return m.as_impl_special();
  }
  if (/class\s*a/i.test(zone.type ?? '')) {
    return m.as_impl_class_a({ lower: zone.lower ?? '18,000 ft MSL' });
  }
  if (zone.lower === 'Surface') {
    return m.as_impl_surface();
  }
  if (zone.lower) {
    return m.as_impl_above({ lower: zone.lower });
  }
  return m.as_impl_controlled();
}

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ENTITIES[c]);
}

// Zone names and altitudes come from the FAA/OpenAIP feeds, so escape them
// before they reach a Leaflet or MapLibre popup's innerHTML.
export function airspacePopupHtml(zone: AirspaceZone): string {
  const floor = zone.lower ? `<br>${m.as_floor()}: ${esc(zone.lower)}` : '';
  const ceiling = zone.upper ? `<br>${m.as_ceiling()}: ${esc(zone.upper)}` : '';
  return (
    `<strong>${esc(zone.name)}</strong><br>${esc(airspaceKind(zone))}` +
    floor +
    ceiling +
    `<br><em>${esc(airspaceImplication(zone))}</em>`
  );
}

// TFR notice as a flight-restriction card matching the alert toast, escaped
// for a Leaflet popup.
export function tfrPopupHtml(n: Notam): string {
  const detail = notamDetailLine(n);
  const place = `${esc(n.type)}: ${esc(cleanTfrDescription(n.description))}`;
  return (
    `<strong>${esc(m.notam_title({ id: n.id }))}</strong>` +
    `<br>${place}` +
    (detail ? `<br>${esc(detail)}` : '')
  );
}

// Active TFRs as restricted airspace zones for the optimizer and mission
// validation, one per area. The vertical band runs from the surface to the
// area's ceiling, so flight above the ceiling validates clean.
export function tfrZones(notams: Notam[]): AirspaceZone[] {
  return notams.flatMap((n) =>
    (n.areas?.length ? n.areas : n.boundary ? [{ boundary: n.boundary, ceilingM: n.ceilingM }] : [])
      .filter((a) => a.boundary.length >= 3)
      .map((a) => ({
        name: `TFR ${n.id}`,
        restricted: true,
        polygon: [a.boundary],
        type: 'TFR',
        lowerM: 0,
        ...(a.ceilingM !== undefined ? { upperM: a.ceilingM } : {})
      }))
  );
}
