import { derived, get, writable } from 'svelte/store';

export interface MissionPlanItem {
    type: string;
    lat: number;
    lon: number;
    alt: number | null;
    notes: string;
    param1: number | null;
    param2: number | null;
    param3: number | null;
    param4: number | null;
    [key: string]: number | string | null; // Allow string indexing
}

export type MissionPlanActions = { [key: number]: MissionPlanItem };

export const missionPlanTitleStore = writable<string>('');
export const missionPlanActionsStore = writable<MissionPlanActions>({});
export const missionCountStore = writable<number>(0);
export const missionIndexStore = writable<number>(0);
export const vehicleMissionTotalStore = writable<number | null>(null);
export const missionCompleteStore = writable<boolean>(true);

function stable(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.keys(value as Record<string, unknown>)
                .sort()
                .map((key) => [key, stable((value as Record<string, unknown>)[key])])
        );
    }
    return value;
}

export function planSnapshot(title: string, actions: MissionPlanActions): string {
    return JSON.stringify(stable([title, actions]));
}

export const savedPlanSnapshotStore = writable<string>(planSnapshot('', {}));

export const planUnsavedStore = derived(
    [missionPlanTitleStore, missionPlanActionsStore, savedPlanSnapshotStore],
    ([title, actions, saved]) => Object.keys(actions).length > 0 && planSnapshot(title, actions) !== saved
);

export function markPlanSaved(): void {
    savedPlanSnapshotStore.set(planSnapshot(get(missionPlanTitleStore), get(missionPlanActionsStore)));
}