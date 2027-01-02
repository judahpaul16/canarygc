<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import DPad from './DPad.svelte';
  import { mapWindow, mapPanel } from '../lib/map-window';
  import Weather from './Weather.svelte';
  import { mavLocationStore, mavSatelliteStore, mavTypeStore, fcProtocolStore, fcFirmwareStore } from '../stores/mavlinkStore';
  import { isSubmarine, isGroundOrSurface, isPlane } from '../lib/flight-modes';
  import { applyMaxSpeed, goToVertical, verticalStep, yawStep, YAW_STEP_DEG, ALTITUDE_STEP_M } from '../lib/vehicle-nudges';
  import { gamepadActiveStore, toggleGamepad } from '../lib/gamepad-session';
  import { m } from '#lib/paraglide/messages.js';

  let maxSpeed: string = $state('');
  let altitudeSetPoint: string = $state('');

  let mavLocation = $derived($mavLocationStore);
  let mavSatellite = $derived($mavSatelliteStore);
  let gamepadActive = $derived($gamepadActiveStore);
  // A submarine commands depth (a positive value dives, so the NED-down z is
  // positive); a rover or boat has no vertical axis and hides the control.
  let submarine = $derived(isSubmarine($mavTypeStore));
  let surface = $derived(isGroundOrSurface($mavTypeStore));
  // A fixed-wing has no strafe: it steers with the gamepad, go-to-altitude,
  // and missions, so the D-Pad nudges are hidden. The yaw buttons stay, they
  // command a course change on a plane. Betaflight has no heading target the
  // station can set, so they hide on a Betaflight board.
  let plane = $derived(isPlane($mavTypeStore));
  let noHeadingTarget = $derived($fcProtocolStore === 'msp' && $fcFirmwareStore !== 'INAV');

  async function setSpeedAndVertical() {
    await applyMaxSpeed(parseFloat(maxSpeed));
    await goToVertical(parseFloat(altitudeSetPoint));
  }


</script>

<div class="controls px-10 rounded-2xl h-full flex items-center overflow-x-auto overflow-y-hidden gap-4"
  {@attach fromAction(mapPanel)}
  >
  <button
    class="gamepad-btn"
    aria-label={m.controls_gamepad_toggle()}
    data-tip={gamepadActive ? m.controls_gamepad_stop() : m.controls_gamepad_fly()}
    data-tip-pos="left"
    onclick={toggleGamepad}
  >
    <i class="fas fa-gamepad {gamepadActive ? 'text-[#61cd89]' : ''}"></i>
  </button>
  <div class="mini-col flex flex-col">
    <div class="mini-map shrink-0 h-48 w-48" {@attach fromAction(mapWindow, () => ({ overlay: false }))}></div>
    <div class="hdop-strip flex justify-between w-full px-2 pt-2">
      <span class="text-xs text-(--mutedText) dark:text-gray-400">
        <a href="https://en.wikipedia.org/wiki/Dilution_of_precision_(navigation)" target="_blank">
          <i class="far fa-question-circle relative">
            <div class="tooltip">&lt; 1:	{m.controls_dop_ideal()}
              <br><br>1 - 2:	{m.controls_dop_excellent()}
              <br><br>2 - 5:	{m.controls_dop_good()}
              <br><br>5 - 10:	{m.controls_dop_moderate()}
              <br><br>10 - 20:	{m.controls_dop_fair()}
              <br><br>&gt; 20:	{m.controls_dop_poor()}
            </div>
          </i>
        </a>
        HDOP: <span class="{mavSatellite.hdop > 20 ? 'text-red-700 dark:text-red-300' : mavSatellite.hdop > 5 && mavSatellite.hdop < 20 ? 'text-yellow-700 dark:text-yellow-300' : 'text-green-700 dark:text-green-300'}">
          {mavSatellite.hdop.toFixed(2)}
        </span>
      </span>
      <span class="text-xs text-(--mutedText) dark:text-gray-400">
        {m.controls_sats()} <span class="{mavSatellite.total < 6 ? 'text-red-700 dark:text-red-300' : 'text-green-700 dark:text-green-300'}">
        {mavSatellite.total}</span>
      </span>
    </div>
  </div>
  <div class="flex w-full justify-center">
    <div class="weather column flex flex-col items-center justify-end">
      <Weather {mavLocation} isDashboard={true} />
    </div>
    <div class="separator"></div>
    <div class="inputs column h-full flex flex-col items-center justify-center text-center min-w-[150px] overflow-auto gap-2 self-center">
      <form>
        <div id="max-speed-container" class="flex flex-col items-center">
          <div class="label text-sm mb-1">{m.controls_max_speed()}<span class="text-xs text-(--mutedText) dark:text-gray-400 mt-1 ml-1">(m/s)</span></div>
          <input type="number" min="0" class="form-input mb-2" placeholder="10 m/s" bind:value={maxSpeed} />
        </div>
        {#if !surface}
          <div class="flex flex-col items-center justify-center">
            <div class="label text-sm mb-1">
              {submarine ? m.controls_go_to_depth() : m.controls_go_to_altitude()}<span class="text-xs text-(--mutedText) dark:text-gray-400 mt-1 ml-1">(m)</span>
            </div>
            <input type="number" min="0" max="100" class="form-input" placeholder="100 m" bind:value={altitudeSetPoint} />
          </div>
        {/if}
        <button class="set-btn text-[8pt] rounded-full py-1 px-3 mt-2"
          onclick={(e) => {
            e.preventDefault();
            setSpeedAndVertical();
          }}>
          {m.controls_set()}
        </button>
      </form>
    </div>
    {#if !surface}
      <div class="separator"></div>
      <div class="alt-btns column flex flex-col items-center justify-center text-center space-y-4">
        <div class="flex flex-col items-center">
          <div class="label text-sm mb-1" title={submarine ? m.controls_ascend() : m.controls_altitude_up()}>{submarine ? m.controls_ascend() : m.controls_altitude_up()}</div>
          <button class="alt-button rounded-full" aria-label={submarine ? m.controls_ascend() : m.controls_altitude_up()} data-tip={submarine ? m.controls_ascend_tip({ step: ALTITUDE_STEP_M }) : m.map_climb({ step: ALTITUDE_STEP_M })} data-tip-pos="top" onclick={() => verticalStep(true)}>
            <i class="alt-up fas fa-arrow-up"></i>
          </button>
        </div>
        <div class="flex flex-col items-center justify-center">
          <div class="label text-sm mb-1" title={submarine ? m.controls_descend() : m.controls_altitude_down()}>{submarine ? m.controls_descend() : m.controls_altitude_down()}</div>
          <button class="alt-button rounded-full" aria-label={submarine ? m.controls_descend() : m.controls_altitude_down()} data-tip={m.map_descend({ step: ALTITUDE_STEP_M })} data-tip-pos="top" onclick={() => verticalStep(false)}>
              <i class="alt-down fas fa-arrow-down"></i>
          </button>
        </div>
      </div>
    {/if}
    {#if !noHeadingTarget}
    <div class="separator"></div>
    <div class="rotate-btns column flex flex-col items-center justify-center text-center space-y-4">
      <div id="rotate-left-button" class="flex flex-col items-center">
        <div class="label text-sm mb-1">{m.controls_yaw_left()}</div>
        <button class="rotate-button rotate-left rounded-full" aria-label={m.controls_yaw_left()} data-tip={m.map_yaw_left({ step: YAW_STEP_DEG })} data-tip-pos="top" onclick={() => yawStep(-1)}>
          <i class="fas fa-rotate-left"></i>
        </button>
      </div>
      <div class="flex flex-col items-center">
        <div class="label text-sm mb-1">{m.controls_yaw_right()}</div>
        <button class="rotate-button rotate-right rounded-full" aria-label={m.controls_yaw_right()} data-tip={m.map_yaw_right({ step: YAW_STEP_DEG })} data-tip-pos="top" onclick={() => yawStep(1)}>
          <i class="fas fa-rotate-right"></i>
        </button>
      </div>
    </div>
    {/if}
  </div>
  {#if !plane}<DPad />{/if}
</div>

<style>
  .column {
    flex: 1;
    padding: 0 1rem;
  }

  .separator {
    width: 2px;
    background-color: var(--tertiaryColor);
    margin: 0 1rem;
  }

  .form-input,
  .alt-button,
  .rotate-button {
    appearance: none;
    background-color: #374151;
    transition: background-color 0.3s ease;
  }

  .set-btn {
    color: var(--fontColor);
    background-color: var(--secondaryColor);
    border: 1px solid var(--tertiaryColor);
  }

  .set-btn:hover {
    color: #ffffff;
    background-color: #4e94f7;
    border: 1px solid var(--secondaryColor);
  }

  input[type='number'] {
    width: 100%;
    padding: 0.5rem;
    border: 1px solid var(--tertiaryColor);
    border-radius: var(--radius-surface);
    background-color: var(--secondaryColor);
    color: var(--fontColor);
    font-size: 10pt;
    transition: border-color 0.3s;
  }

  input[type='number']::placeholder {
    color: var(--placeholderText);
  }

  .form-input {
    border: 1px solid #374151;
    padding: 0.5rem;
  }

  .form-input:focus {
    outline: none;
    border-color: #66e1ff;
  }

  .alt-button,
  .rotate-button {
    display: flex;
    justify-content: center;
    align-items: center;
    width: 3rem;
    height: 3rem;
    background-color: var(--tertiaryColor);
    color: var(--controlIcon);
    font-size: 1.5rem;
    cursor: pointer;
    transition: background-color 0.3s;
    border: none;
  }

  .alt-button:hover,
  .rotate-button:hover {
    filter: brightness(1.1);
  }

  .rotate-left:hover {
    animation: rotate-left 0.6s;
    color: #4e94f7;
  }

  .rotate-right:hover {
    animation: rotate-right 0.6s;
    color: #4e94f7;
  }

  .tooltip {
    position: absolute;
    top: -1000%;
    left: 0;
    height: auto;
    max-width: 200px;
    display: flex;
    margin-bottom: 0.5rem;
    padding: 0.5rem;
    border-radius: var(--radius-control);
    white-space: nowrap;
    opacity: 0;
    visibility: hidden;
    transition: opacity 0.3s, visibility 0.3s, transform 0.3s;
    z-index: 1;
  }

  i:hover .tooltip {
    opacity: 1;
    visibility: visible;
    transform: translateY(-45px);
  }

  @keyframes rotate-left {
    0% {
      transform: rotate(0deg);
    }
    100% {
      transform: rotate(-360deg);
    }
  }

  @keyframes rotate-right {
    0% {
      transform: rotate(0deg);
    }
    100% {
      transform: rotate(360deg);
    }
  }

  .alt-button:hover .alt-up {
    transform: translateY(-0.2rem);
    color: #4e94f7;
  }

  .alt-button:hover .alt-down  {
    transform: translateY(0.2rem);
    color: #4e94f7;
  }
  
  .label {
    font-size: 10pt;
  }

  .controls {
    position: relative;
    color: var(--fontColor);
  }

  /* Pinned to the card's inner corner: absolute against the component root,
     out of flow, so the flex row of control columns never shifts. Sits above
     the D-pad's own tooltip layer so its tooltip is never covered. */
  .gamepad-btn {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    z-index: 65;
    width: 2.25rem;
    height: 2.25rem;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--fontColor);
    background-color: var(--secondaryColor);
    border: 2px solid var(--tertiaryColor);
    border-radius: 9999px;
    cursor: pointer;
  }

  .gamepad-btn:hover {
    filter: brightness(1.2);
  }

  /* :global reaches child-component roots (the D-pad); the scoped universal
     selector only matches this component's own elements, leaving embedded
     components inert inside the pass-through card. */
  .controls > :global(*) {
    pointer-events: auto;
  }

  .mini-col {
    pointer-events: none;
  }

  .hdop-strip {
    pointer-events: auto;
  }

  /* Mobile Styles */
  @media (max-width: 990px) {
    /* The mini-map spans the full card width here, so the corner button gets
       its own strip of card above it instead of overlapping the map corner. */
    .controls {
      padding: 1rem;
      padding-top: 3.5rem;
      display: block;
    }

    .controls > * {
      display: flex;
      align-items: normal;
      justify-content: center;
      width: 100%;
      margin: auto;
    }

    .controls > .gamepad-btn {
      width: 2.25rem;
      margin: 0;
      align-items: center;
    }

    .mini-map {
      width: auto;
    }

    .controls > div > div:nth-of-type(2) {
      flex-direction: row;
    }

    .weather {
      display: none;
    }

    .inputs {
      max-height: fit-content;
      padding: 1em;
    }

    .inputs, .rotate-btns {
      display: ruby;
    }

    #rotate-left-button {
      margin-right: 1rem;
    }

    .flex {
      flex-direction: column;
    }

    .separator {
      display: none;
    }

    .form-input {
      padding: 0.5rem 1rem;
    }

    .alt-button,
    .rotate-button {
      width: 2rem;
      height: 2rem;
      font-size: 1rem;
    }

    .alt-btns {
      flex-direction: row;
      align-items: baseline;
      gap: 1rem;
    }
  }
</style>
