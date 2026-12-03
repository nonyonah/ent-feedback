export const pulseMonthlyTokenCap = 100_000;

export function pulseReservation(input: unknown) {
  return new TextEncoder().encode(JSON.stringify(input)).length + 1024 + 2048;
}

export function pulseBudgetAllows(used: number, reservation: number, cap = pulseMonthlyTokenCap) {
  return Number.isSafeInteger(used) && Number.isSafeInteger(reservation) && used >= 0 && reservation > 0 && used + reservation <= cap;
}
