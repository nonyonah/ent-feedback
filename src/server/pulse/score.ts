export interface PulseScoreInput {
  uniqueVoters: number;
  uniqueCommenters: number;
  uniqueLensReporters: number;
  last14: number;
  prev14: number;
  severity?: 'default' | 'lens-evidence' | 'blocking';
  effort?: 1 | 2 | 3;
}

export function scorePulse(input: PulseScoreInput) {
  for (const value of [input.uniqueVoters, input.uniqueCommenters, input.uniqueLensReporters, input.last14, input.prev14]) {
    if (!Number.isFinite(value) || value < 0) throw new Error('Counts must be finite and nonnegative');
  }
  const demand = Math.log1p(input.uniqueVoters + 0.5 * input.uniqueCommenters + 2 * input.uniqueLensReporters);
  const momentum = Math.min(3, Math.max(0.5, input.last14 / Math.max(input.prev14, 1)));
  const severity = input.severity === 'blocking' ? 2 : input.severity === 'lens-evidence' ? 1.5 : 1;
  const segment = 1;
  const effort = input.effort ?? 2;
  if (![1, 2, 3].includes(effort)) throw new Error('Invalid effort');
  return {inputs: {...input, severity: input.severity ?? 'default', effort}, demand, momentum, severity, segment, effort, priority: demand * momentum * severity * segment / effort};
}
