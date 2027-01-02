export function missionLegs(vehicleTotal: number | null, planCount: number): number {
  return vehicleTotal !== null && vehicleTotal > 0 ? vehicleTotal - 1 : planCount;
}

export function missionProgressPercent(index: number, legs: number, fractionOfLeg: number): number {
  if (!(legs > 0) || !(index > 0)) return 0;
  const legShare = 100 / legs;
  const fraction = Number.isFinite(fractionOfLeg) ? Math.min(Math.max(fractionOfLeg, 0), 1) : 0;
  const percent = legShare * (index - 1) + legShare * fraction;
  return parseFloat(Math.min(Math.max(percent, 0), 100).toFixed(2));
}
