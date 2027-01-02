<script lang="ts">
  import { tick } from 'svelte';
  import { get } from 'svelte/store';
  import { mapFocusStore } from '../stores/mapStore';
  import { mavLocationStore } from '../stores/mavlinkStore';
  import { focusRing, parseCoordinates, type Place } from '../lib/geocode';
  import { getLocale } from '#lib/paraglide/runtime.js';
  import { m } from '#lib/paraglide/messages.js';

  let { compact = false }: { compact?: boolean } = $props();

  let query = $state('');
  let open = $state(false);
  let busy = $state(false);
  let places: Place[] = $state([]);
  let message = $state('');
  let listOpen = $state(false);
  let inputEl: HTMLInputElement | undefined = $state();
  let rootEl: HTMLElement | undefined = $state();

  const expanded = $derived(!compact || open);

  function jump(place: { lat: number; lon: number; extent?: Place['extent'] }) {
    mapFocusStore.set(focusRing(place));
  }

  async function search(event?: Event) {
    event?.preventDefault();
    const q = query.trim();
    if (!q || busy) return;
    const coords = parseCoordinates(q);
    if (coords) {
      places = [];
      message = '';
      listOpen = false;
      jump(coords);
      return;
    }
    busy = true;
    message = '';
    try {
      const params = new URLSearchParams({ q, lang: getLocale() });
      const loc = get(mavLocationStore) as { lat?: number; lng?: number } | null;
      if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng) && (loc.lat !== 0 || loc.lng !== 0)) {
        params.set('lat', String(loc.lat));
        params.set('lon', String(loc.lng));
      }
      const res = await fetch(`/api/geocode?${params}`);
      const body = (await res.json()) as { places?: Place[] };
      places = body.places ?? [];
      if (!res.ok) message = m.map_search_failed();
      else if (places.length === 0) message = m.map_search_none();
      else jump(places[0]);
    } catch {
      places = [];
      message = m.map_search_failed();
    } finally {
      busy = false;
      listOpen = places.length > 1 || message !== '';
    }
  }

  function pick(place: Place) {
    query = place.label;
    listOpen = false;
    jump(place);
  }

  let opening = false;

  async function openSearch() {
    opening = true;
    open = true;
    await tick();
    inputEl?.focus();
    opening = false;
  }

  function closeSearch() {
    open = false;
    listOpen = false;
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    if (listOpen) listOpen = false;
    else if (compact) closeSearch();
  }

  function onFocusOut(event: FocusEvent) {
    if (opening) return;
    const next = event.relatedTarget as Node | null;
    if (next && rootEl?.contains(next)) return;
    listOpen = false;
    if (compact && !query.trim()) open = false;
  }
</script>

<div class={['map-search', { compact, expanded }]} bind:this={rootEl} onfocusout={onFocusOut}>
  {#if expanded}
    <form class="search-field" role="search" onsubmit={search}>
      <i class="fas fa-magnifying-glass lead" aria-hidden="true"></i>
      <input
        bind:this={inputEl}
        bind:value={query}
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        spellcheck="false"
        placeholder={m.map_search_placeholder()}
        aria-label={m.map_search_placeholder()}
        onkeydown={onKeydown}
      />
      {#if busy}
        <i class="fas fa-circle-notch fa-spin trail" aria-hidden="true"></i>
      {:else}
        <button type="submit" class="trail-btn" aria-label={m.map_search_button()}>
          <i class="fas fa-arrow-right" aria-hidden="true"></i>
        </button>
      {/if}
      {#if compact}
        <button type="button" class="trail-btn" aria-label={m.map_search_close()} onclick={closeSearch}>
          <i class="fas fa-xmark" aria-hidden="true"></i>
        </button>
      {/if}
    </form>
    {#if listOpen}
      <ul class="results" role="listbox" aria-label={m.map_search_placeholder()}>
        {#if message}
          <li class="note">{message}</li>
        {:else}
          {#each places as place, i (i)}
            <li>
              <button type="button" role="option" aria-selected="false" onclick={() => pick(place)}>{place.label}</button>
            </li>
          {/each}
        {/if}
      </ul>
    {/if}
  {:else}
    <button type="button" class="search-open" aria-label={m.map_search_open()} onclick={openSearch}>
      <i class="fas fa-magnifying-glass"></i>
    </button>
  {/if}
</div>

<style>
  .map-search {
    position: absolute;
    top: 10px;
    left: 52px;
    z-index: 2;
    pointer-events: auto;
    width: min(18rem, calc(var(--ww, 100vw) - 20rem));
    min-width: 12rem;
  }
  .map-search.compact {
    width: auto;
    min-width: 0;
  }
  .map-search.compact.expanded {
    left: 10px;
    right: 10px;
    width: auto;
    z-index: 11;
  }
  .search-open {
    width: 2.25rem;
    height: 2.25rem;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--fontColor);
    background-color: var(--secondaryColor);
    border: 2px solid var(--primaryColor);
    border-radius: 9999px;
    opacity: 0.95;
    transition: opacity 0.15s ease, transform 0.15s ease;
  }
  .search-open:hover,
  .search-open:focus-visible {
    opacity: 0.75;
    transform: scale(1.05);
  }
  .search-field {
    display: flex;
    align-items: center;
    height: 2.25rem;
    padding: 0 0.25rem 0 0.75rem;
    gap: 0.35rem;
    color: var(--fontColor);
    background-color: var(--secondaryColor);
    border: 2px solid var(--primaryColor);
    border-radius: 9999px;
    opacity: 0.95;
  }
  .search-field:focus-within {
    opacity: 1;
    outline: 2px solid var(--accentText, #66e1ff);
    outline-offset: 1px;
  }
  .lead,
  .trail {
    font-size: 0.8rem;
    opacity: 0.8;
    flex-shrink: 0;
  }
  .trail {
    width: 1.75rem;
    text-align: center;
  }
  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    background: transparent;
    border: none;
    outline: none;
    color: inherit;
    font-size: 0.85rem;
    text-overflow: ellipsis;
  }
  input::placeholder {
    color: var(--placeholderText, color-mix(in oklab, currentcolor 55%, transparent));
  }
  input::-webkit-search-cancel-button {
    display: none;
  }
  .trail-btn {
    width: 1.75rem;
    height: 1.75rem;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 9999px;
    color: inherit;
    font-size: 0.8rem;
  }
  .trail-btn:hover,
  .trail-btn:focus-visible {
    background-color: color-mix(in oklab, currentcolor 15%, transparent);
  }
  .results {
    position: absolute;
    top: calc(100% + 0.35rem);
    left: 0;
    right: 0;
    max-height: 14rem;
    overflow-y: auto;
    margin: 0;
    padding: 0.25rem;
    list-style: none;
    color: var(--fontColor);
    background-color: var(--secondaryColor);
    border: 2px solid var(--primaryColor);
    border-radius: 0.75rem;
    box-shadow: var(--surfaceShadow, 0 6px 18px rgba(0, 0, 0, 0.3));
  }
  .results button {
    display: block;
    width: 100%;
    text-align: left;
    padding: 0.45rem 0.6rem;
    border-radius: 0.5rem;
    font-size: 0.8rem;
    line-height: 1.25;
  }
  .results button:hover,
  .results button:focus-visible {
    background-color: color-mix(in oklab, currentcolor 12%, transparent);
  }
  .note {
    padding: 0.45rem 0.6rem;
    font-size: 0.8rem;
    color: var(--mutedText, #8b95a5);
  }

  @media (max-width: 990px) {
    .search-field {
      height: 2.75rem;
    }
    .search-open {
      width: 2rem;
      height: 2rem;
      font-size: small;
    }
    input {
      font-size: 16px;
    }
    .trail-btn {
      width: 2.25rem;
      height: 2.25rem;
    }
    .results button {
      padding: 0.7rem 0.75rem;
      font-size: 0.9rem;
    }
  }
</style>
