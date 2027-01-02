import { get } from 'svelte/store';
import { fcProtocolStore, fcFirmwareStore } from '../stores/mavlinkStore';
import { showModal, notify } from './overlays';
import { setFlightMode, takeoff } from './mavlink-client';
import { isPlane } from './flight-modes';
import { takeoffCheck } from './preflight';
import { landNow, planeHasLandingSequence } from './landing';
import {
  takeoffInavWithConfirm,
  startGuidanceWithConfirm,
  stopInavMission,
  stopGuidance
} from './guidance-session';
import { m } from '#lib/paraglide/messages.js';

// Each firmware flies its own way: a MAVLink autopilot takes off and lands
// through its own commands, INAV runs its onboard takeoff and mission over MSP,
// and Betaflight (no waypoint engine) flies by companion guidance from the
// station, so its "take off" and "land" map onto starting and stopping that.
function fcIsMsp(): boolean {
  return get(fcProtocolStore) === 'msp';
}
function fcIsInav(): boolean {
  return get(fcProtocolStore) === 'msp' && get(fcFirmwareStore) === 'INAV';
}

function initTakeoff(): void {
  showModal({
    title: m.tl_confirm_takeoff_title(),
    content: m.tl_confirm_takeoff_body(),
    confirmation: true,
    inputs: [
      {
        type: 'number',
        placeholder: m.tl_altitude_placeholder(),
        required: true
      }
    ],
    onConfirm: async (values) => {
      const altM = parseInt(values[0]);
      if (!(await takeoffCheck(altM))) return;
      await takeoff(altM);
    }
  });
}

function initLanding(): void {
  const plane = isPlane();
  const landLabel = !plane
    ? m.tl_choice_land_here()
    : planeHasLandingSequence()
      ? m.tl_choice_land_sequence()
      : m.tl_autoland_checkbox();
  showModal({
    title: m.tl_confirm_landing_title(),
    content: m.tl_land_or_rtl(),
    confirmation: true,
    inputs: [
      {
        type: 'select',
        placeholder: m.tl_land_or_rtl(),
        required: true,
        value: 'land',
        options: [
          { value: 'land', label: landLabel },
          { value: 'rtl', label: m.tl_choice_rtl() }
        ]
      }
    ],
    onConfirm: async (values) => {
      if (values[0] === 'rtl') {
        await setFlightMode('RTL');
        notify({
          title: m.tl_returning(),
          content: plane ? m.tl_returning_body() : m.tl_returning_vehicle_body(),
          type: 'info'
        });
        return;
      }
      if (!plane) {
        await landNow();
        return;
      }
      const landing = await landNow(true);
      notify({
        title: landing ? m.tl_landing() : m.tl_returning(),
        content: landing ? m.tl_landing_body() : m.tl_returning_body(),
        type: landing ? 'success' : 'warning'
      });
    }
  });
}

export function takeoffWithConfirm(): void {
  if (fcIsInav()) takeoffInavWithConfirm();
  else if (fcIsMsp()) startGuidanceWithConfirm();
  else initTakeoff();
}

export function landWithConfirm(): void {
  if (fcIsInav()) stopInavMission();
  else if (fcIsMsp()) stopGuidance();
  else initLanding();
}
