<script lang="ts">
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { mavLocationStore } from '../stores/mavlinkStore';
  import {
    cToF,
    compassPoint,
    hpaToInHg,
    ktToMs,
    metersToFt,
    metersToSm,
    msToKt,
    tafLines,
    type CeilingFtAgl,
    type FlightCategory,
    type Metar,
    type TafPeriod,
    type WeatherDetails
  } from '../lib/weather';
  import { getLocale } from '#lib/paraglide/runtime.js';
  import { m } from '#lib/paraglide/messages.js';

  const REFRESH_MS = 60_000;
  const CATEGORY_COLOR: Record<FlightCategory, string> = {
    VFR: '#22c55e',
    MVFR: '#3b82f6',
    IFR: '#ef4444',
    LIFR: '#d946ef'
  };

  let details = $state<WeatherDetails | null>(null);
  let failed = $state(false);
  let nowMs = $state(Date.now());

  async function load() {
    const { lat, lng } = get(mavLocationStore);
    try {
      const res = await fetch(`/api/weather?lat=${lat}&lon=${lng}`);
      if (!res.ok) throw new Error(`weather responded ${res.status}`);
      details = await res.json();
      failed = false;
    } catch {
      failed = true;
    }
    nowMs = Date.now();
  }

  onMount(() => {
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  });

  const number = (value: number, digits = 0) =>
    value.toLocaleString(getLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });

  const relative = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'always', style: 'short' });
  const age = (observedAt: number) => relative.format(-Math.max(0, Math.round((nowMs / 1000 - observedAt) / 60)), 'minute');

  const distance = (site: { distanceM: number; bearingDeg: number }) =>
    `${number(metersToSm(site.distanceM), 1)} mi ${compassPoint(site.bearingDeg)}`;

  const source = (metar: Metar) => `${metar.station}, ${distance(metar)}, ${age(metar.observedAt)}`;

  const temperature = (c: number) => `${number(c, 1)}°C / ${number(cToF(c), 1)}°F`;

  function visibility(sm: string | null): string {
    return sm === null ? m.weather_not_reported() : m.weather_statute_miles({ value: sm });
  }

  function ceiling(value: CeilingFtAgl): string {
    if (value === 'unreported') return m.weather_not_reported();
    return value === 'none' ? m.weather_ceiling_none() : m.weather_feet_agl({ feet: number(value) });
  }

  const knots = (kt: number) => `${number(kt)} kt (${number(ktToMs(kt), 1)} m/s)`;

  function wind(kt: number | null, dir: number | 'VRB' | null, gustKt: number | null): string {
    if (kt === null) return m.weather_not_reported();
    if (kt === 0) return m.weather_calm();
    const from = dir === 'VRB' ? m.weather_variable() : dir === null ? '' : `${number(dir)}° ${compassPoint(dir)}`;
    const gust = gustKt ? m.weather_gusts({ speed: knots(gustKt) }) : '';
    return [from, knots(kt), gust].filter(Boolean).join(', ');
  }

  const clouds = (report: Metar | TafPeriod) =>
    report.clouds
      .map((c) => (c.baseFt === null ? c.cover : `${c.cover} ${number(c.baseFt)} ft`))
      .join(', ');

  function zulu(epochS: number): string {
    const iso = new Date(epochS * 1000).toISOString();
    return `${iso.slice(8, 10)} ${iso.slice(11, 16)}Z`;
  }

  const metars = $derived(Array.isArray(details?.metars) ? details.metars : []);
  const taf = $derived(details && typeof details.taf === 'object' ? details.taf : null);
  const model = $derived(details && typeof details.model === 'object' ? details.model : null);

  const headline = $derived.by(() => {
    const category = metars.find((x) => x.category !== null);
    const vis = metars.find((x) => x.visibilitySm !== null);
    const ceil = metars.find((x) => x.ceiling !== 'unreported');
    const windy = metars.find((x) => x.windKt !== null);
    return [
      { id: 'visibility', label: m.weather_visibility(), value: visibility(vis?.visibilitySm ?? null), from: vis },
      { id: 'ceiling', label: m.weather_ceiling(), value: ceiling(ceil?.ceiling ?? 'unreported'), from: ceil },
      {
        id: 'category',
        label: m.weather_flight_category(),
        value: category?.category ?? m.weather_not_reported(),
        from: category,
        color: category?.category ? CATEGORY_COLOR[category.category] : undefined
      },
      {
        id: 'wind',
        label: m.weather_wind(),
        value: wind(windy?.windKt ?? null, windy?.windDir ?? null, windy?.gustKt ?? null),
        from: windy
      }
    ];
  });

  const modelRows = $derived.by(() => {
    if (!model) return [];
    const show = <T,>(value: T | null, format: (v: T) => string) => (value === null ? null : format(value));
    const rows: [string, string | null][] = [
      [m.weather_visibility(), show(model.visibilityM, (v) => m.weather_statute_miles({ value: number(metersToSm(v), 1) }))],
      [
        m.weather_wind(),
        show(model.windMs, (v) => wind(msToKt(v), model.windDir, model.gustMs === null ? null : msToKt(model.gustMs)))
      ],
      [m.weather_temperature(), show(model.tempC, temperature)],
      [m.weather_dew_point(), show(model.dewpointC, temperature)],
      [m.weather_humidity(), show(model.humidityPct, (v) => `${number(v)}%`)],
      [
        m.weather_cloud_cover(),
        show(model.cloudPct, (v) => {
          const { cloudLowPct: low, cloudMidPct: mid, cloudHighPct: high } = model;
          if (low === null || mid === null || high === null) return `${number(v)}%`;
          return `${number(v)}% (${m.weather_cloud_layers({ low: number(low), mid: number(mid), high: number(high) })})`;
        })
      ],
      [m.weather_rain_chance_label(), show(model.rainChancePct, (v) => `${number(v)}%`)],
      [m.weather_precipitation(), show(model.precipitationMm, (v) => `${number(v, 1)} mm`)],
      [m.weather_pressure(), show(model.pressureHpa, (v) => `${number(hpaToInHg(v), 2)} inHg / ${number(v)} hPa`)],
      [
        m.weather_freezing_level(),
        show(model.freezingLevelM, (v) => `${number(metersToFt(v))} ft / ${number(v)} m MSL`)
      ],
      [m.weather_sunrise(), model.sunriseLocal],
      [m.weather_sunset(), model.sunsetLocal]
    ];
    return rows.filter((row): row is [string, string] => row[1] !== null);
  });
</script>

{#snippet categoryBadge(category: FlightCategory | null)}
  {#if category}
    <span class="badge" style:background-color={CATEGORY_COLOR[category]}>{category}</span>
  {/if}
{/snippet}

<div class="weather-details">
  {#if !details}
    <p class="note" role="status">{failed ? m.weather_fetch_error() : m.common_loading()}</p>
  {:else}
    {#if failed}
      <p class="note" role="status">{m.weather_fetch_error()}</p>
    {/if}

    {#if metars.length > 0}
      <dl class="headline">
        {#each headline as item (item.id)}
          <div class="tile" data-field={item.id}>
            <dt>{item.label}</dt>
            <dd style:color={item.color}>{item.value}</dd>
            {#if item.from}<dd class="source">{source(item.from)}</dd>{/if}
          </div>
        {/each}
      </dl>
    {/if}

    <section>
      <h3>{m.weather_metars()}</h3>
      {#if details.metars === 'failed'}
        <p class="note">{m.weather_metars_error()}</p>
      {:else}
        {#each metars as metar (metar.station)}
          <article class="report">
            <header>
              <strong>{metar.station}</strong>
              {@render categoryBadge(metar.category)}
              <span class="site">{metar.name}</span>
              <span class="source">{distance(metar)}, {age(metar.observedAt)}</span>
            </header>
            <dl class="facts">
              <div><dt>{m.weather_visibility()}</dt><dd>{visibility(metar.visibilitySm)}</dd></div>
              <div><dt>{m.weather_ceiling()}</dt><dd>{ceiling(metar.ceiling)}</dd></div>
              <div><dt>{m.weather_wind()}</dt><dd>{wind(metar.windKt, metar.windDir, metar.gustKt)}</dd></div>
              {#if metar.clouds.length > 0}
                <div><dt>{m.weather_clouds()}</dt><dd>{clouds(metar)}</dd></div>
              {/if}
              {#if metar.tempC !== null}
                <div><dt>{m.weather_temperature()}</dt><dd>{temperature(metar.tempC)}</dd></div>
              {/if}
              {#if metar.dewpointC !== null}
                <div><dt>{m.weather_dew_point()}</dt><dd>{temperature(metar.dewpointC)}</dd></div>
              {/if}
              {#if metar.altimeterHpa !== null}
                <div>
                  <dt>{m.weather_altimeter()}</dt>
                  <dd>{number(hpaToInHg(metar.altimeterHpa), 2)} inHg / {number(metar.altimeterHpa)} hPa</dd>
                </div>
              {/if}
              {#if metar.weather}
                <div><dt>{m.weather_present()}</dt><dd>{metar.weather}</dd></div>
              {/if}
            </dl>
            <code>{metar.raw}</code>
          </article>
        {:else}
          <p class="note">{m.weather_metars_none()}</p>
        {/each}
      {/if}
    </section>

    <section>
      <h3>{m.weather_taf()}</h3>
      {#if details.taf === 'failed'}
        <p class="note">{m.weather_taf_error()}</p>
      {:else if !taf}
        <p class="note">{m.weather_taf_none()}</p>
      {:else}
        <article class="report">
          <header>
            <strong>{taf.station}</strong>
            <span class="site">{taf.name}</span>
            <span class="source">{distance(taf)}</span>
          </header>
          <ul class="periods">
            {#each taf.periods as period, i (i)}
              <li>
                <span class="when">
                  {period.probability ? `PROB${period.probability} ` : ''}{period.change && period.change !== 'PROB' ? `${period.change} ` : ''}{zulu(period.from)} – {zulu(period.to)}
                </span>
                <span>
                  {[
                    period.visibilitySm === null ? '' : `${m.weather_visibility()}: ${visibility(period.visibilitySm)}`,
                    period.ceiling === 'unreported' ? '' : `${m.weather_ceiling()}: ${ceiling(period.ceiling)}`,
                    period.windKt === null ? '' : `${m.weather_wind()}: ${wind(period.windKt, period.windDir, period.gustKt)}`,
                    period.weather ?? ''
                  ].filter(Boolean).join(' · ')}
                </span>
              </li>
            {/each}
          </ul>
          <code>{tafLines(taf.raw).join('\n')}</code>
        </article>
      {/if}
    </section>

    <section>
      <h3>{m.weather_model_heading()}</h3>
      {#if model}
        <dl class="facts report">
          {#each modelRows as [label, value] (label)}
            <div><dt>{label}</dt><dd>{value}</dd></div>
          {/each}
        </dl>
      {:else}
        <p class="note">{m.weather_fetch_error()}</p>
      {/if}
    </section>

    <p class="credits">
      <a href="https://aviationweather.gov" target="_blank" rel="noopener">NOAA Aviation Weather Center</a>,
      <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>
    </p>
  {/if}
</div>

<style>
  .weather-details {
    white-space: normal;
    text-align: left;
    font-size: 0.85rem;
    line-height: 1.4;
  }

  .headline {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.6rem;
  }

  .tile,
  .report {
    padding: 0.6rem 0.8rem;
    border: 1px solid rgb(from var(--fontColor) r g b / 0.1);
    border-radius: var(--radius-control);
    background: rgb(from var(--tertiaryColor) r g b / 0.3);
  }

  .report + .report {
    margin-top: 0.55rem;
  }

  dt {
    font-size: 0.75rem;
    opacity: 0.7;
  }

  .tile dd:not(.source) {
    font-size: 1.05rem;
    font-weight: 600;
  }

  .source,
  .credits {
    font-size: 0.75rem;
    opacity: 0.7;
  }

  h3 {
    margin: 1.1rem 0 0.45rem;
    font-size: 0.95rem;
    font-weight: 700;
  }

  .report header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.5rem;
    margin-bottom: 0.45rem;
  }

  .report header .source {
    margin-left: auto;
  }

  .badge {
    padding: 0 0.45rem;
    border-radius: 9999px;
    color: #ffffff;
    font-size: 0.7rem;
    font-weight: 700;
  }

  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
    gap: 0.4rem 0.9rem;
  }

  code {
    display: block;
    margin-top: 0.55rem;
    padding-top: 0.45rem;
    border-top: 1px dashed rgb(from var(--fontColor) r g b / 0.15);
    font-family: ui-monospace, monospace;
    font-size: 0.75rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .periods li + li {
    margin-top: 0.4rem;
  }

  .when {
    display: block;
    font-weight: 600;
  }

  .note {
    opacity: 0.8;
  }

  .credits {
    margin-top: 0.9rem;
  }

  @media (max-width: 480px) {
    .headline {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
