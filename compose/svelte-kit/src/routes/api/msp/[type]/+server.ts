import { json, type RequestHandler } from '@sveltejs/kit';
import {
	mspConfigured,
	detectFc,
	readTelemetry,
	rebootToBootloader,
	uploadMissionMsp,
	mspCalibrate,
	readModeConfig,
	readMotors,
	sendMspCommand,
	getSetting,
	setSetting,
	type MspMissionItem
} from '#lib/server/msp.ts';
import {
	startGuidance,
	stopGuidance,
	heartbeatGuidance,
	guidanceStatus,
	type StartGuidanceOptions
} from '#lib/server/msp-guidance.ts';
import { startMspManual, sendMspManualFrame, stopMspManual } from '#lib/server/msp-manual.ts';
import {
	startInavMission,
	startInavTakeoff,
	stopInavMission,
	heartbeatInavMission,
	inavMissionStatus
} from '#lib/server/inav-mission.ts';
import { planInavEngage } from '#lib/inav-mission.ts';
import type { GuidancePoint } from '#lib/msp-guidance.ts';

export const GET: RequestHandler = async (event): Promise<Response> => {
	switch (event.params.type) {
		case 'status':
			return json({ configured: mspConfigured() });
		case 'detect':
			try {
				return json(await detectFc());
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'telemetry':
			try {
				return json(await readTelemetry());
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'guidance_status':
			return json(guidanceStatus());
		case 'inav_status':
			return json(inavMissionStatus());
		case 'motors':
			try {
				return json({ motors: await readMotors() });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'inav_mode_config':
			try {
				const mode = await readModeConfig();
				return json({ ...mode, plan: planInavEngage(mode) });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'rth_landing':
			try {
				const fc = await detectFc();
				if (fc.firmware !== 'INAV') return json({ platform: fc.platform, value: null });
				const raw = await getSetting('nav_rth_allow_landing');
				return json({ platform: fc.platform, value: raw.length ? raw[0] : null });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		default:
			return new Response('Unknown MSP request', { status: 404 });
	}
};

export const POST: RequestHandler = async (event): Promise<Response> => {
	switch (event.params.type) {
		case 'reboot-bootloader':
			try {
				await rebootToBootloader();
				return json({ ok: true });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'load_mission':
			try {
				const items = (await event.request.json()) as MspMissionItem[];
				const result = await uploadMissionMsp(items);
				return json(result, { status: result.ok ? 200 : 400 });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'guidance_start':
			try {
				const body = (await event.request.json()) as {
					waypoints: GuidancePoint[];
					options?: StartGuidanceOptions;
				};
				const result = await startGuidance(body.waypoints ?? [], body.options ?? {});
				return json(result, { status: result.ok ? 200 : 400 });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'manual_start':
			try {
				const result = await startMspManual();
				return json(result, { status: result.ok ? 200 : 400 });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'manual_stop':
			await stopMspManual();
			return json({ ok: true });
		case 'command':
			try {
				const body = (await event.request.json()) as { code: number; payload?: number[]; v2?: boolean };
				if (typeof body.code !== 'number') return json({ error: 'A numeric MSP code is required' }, { status: 400 });
				return json(await sendMspCommand(body.code, body.payload ?? [], !!body.v2));
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'manual_control': {
			const h = event.request.headers;
			const num = (k: string, d = 0) => {
				const v = parseInt(h.get(k) ?? '');
				return Number.isFinite(v) ? v : d;
			};
			try {
				await sendMspManualFrame({ x: num('x'), y: num('y'), z: num('z', 500), r: num('r') });
				return json({ ok: true });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		}
		case 'calibrate':
			try {
				const body = (await event.request.json()) as { kind: string };
				const result = await mspCalibrate(body.kind);
				return json(result, { status: result.ok ? 200 : 400 });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'guidance_stop':
			stopGuidance();
			return json({ ok: true });
		case 'guidance_heartbeat':
			heartbeatGuidance();
			return json({ ok: true });
		case 'inav_mission_start':
			try {
				const body = (await event.request.json().catch(() => ({}))) as { waypoints?: MspMissionItem[] };
				const result = await startInavMission(body.waypoints);
				return json(result, { status: result.ok ? 200 : 400 });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'inav_takeoff':
			try {
				const body = (await event.request.json().catch(() => ({}))) as { altM?: number };
				const result = await startInavTakeoff(Number(body.altM) || 10);
				return json(result, { status: result.ok ? 200 : 400 });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'inav_stop':
			stopInavMission();
			return json({ ok: true });
		case 'rth_landing':
			try {
				const body = (await event.request.json()) as { value?: number };
				const value = Number(body.value);
				if (![0, 1, 2].includes(value)) return json({ error: 'The landing value must be 0, 1, or 2' }, { status: 400 });
				// Applied in place, not saved: it governs returns until power-off.
				await setSetting('nav_rth_allow_landing', [value]);
				return json({ ok: true });
			} catch (err) {
				return json({ error: (err as Error).message }, { status: 503 });
			}
		case 'inav_heartbeat':
			heartbeatInavMission();
			return json({ ok: true });
		default:
			return new Response('Unknown MSP request', { status: 404 });
	}
};
