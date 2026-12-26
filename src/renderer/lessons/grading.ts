export type Part = 'L01' | 'M01';
export type Group = 'operation' | 'process' | 'dimension' | 'review';
export type Weights = Record<Group, number>;
export type Finding = {
  id: string;
  group: Group;
  cost: number;
  label: string;
  fix: string;
  critical?: boolean;
};
export type Reading = {
  part: Part;
  program: number;
  offset: number | null;
  target: number;
  tolerance: number;
  uncertainty: number;
  measured?: number;
};
export type Analysis = {
  value: number;
  delta: number;
  side: number | null;
  verdict: '合格' | '超差' | '待复核';
  cause: string;
  programIssue: boolean;
  offsetIssue: boolean | null;
  restoreProgram: number | null;
  restoreOffset: number;
  restoreBoth: number;
  traceable: boolean;
};
export type Score = {
  points: Weights;
  total: number;
  critical: boolean;
  items: Finding[];
};

const GROUPS: readonly Group[] = ['operation', 'process', 'dimension', 'review'];
const SCALE = 1e9;

function roundMm(value: number): number {
  const rounded = Math.abs(value) >= 4e6 ? value : Math.round(value * SCALE) / SCALE;
  return rounded === 0 ? 0 : rounded;
}

function checkFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
}

function checkNonNegative(value: number, name: string): void {
  checkFinite(value, name);
  if (value < 0) throw new RangeError(`${name} must be nonnegative`);
}

function isGroup(value: string): value is Group {
  return value === 'operation' || value === 'process' || value === 'dimension' || value === 'review';
}

export function analyze(r: Reading): Analysis {
  if (!['L01','M01'].includes(r.part)) throw new RangeError('part must be L01 or M01');
  checkFinite(r.program, 'program');
  checkFinite(r.target, 'target');
  if (r.target <= 0) throw new RangeError('target must be positive');
  checkNonNegative(r.tolerance, 'tolerance');
  checkNonNegative(r.uncertainty, 'uncertainty');
  if (r.offset !== null) checkFinite(r.offset, 'offset');
  if (r.measured !== undefined) checkFinite(r.measured, 'measured');

  const sign = r.part === 'L01' ? 1 : -1;
  const nominal = sign * r.target;
  const predicted = r.offset === null ? null : roundMm(sign * (r.program + r.offset));
  let value: number;
  if (r.measured !== undefined) value = roundMm(r.measured);
  else if (predicted !== null) value = predicted;
  else throw new RangeError('measured is required when offset is null');

  const delta = roundMm(value - r.target);
  const side = r.part === 'L01' ? roundMm(delta / 2) : null;
  const absDelta = Math.abs(delta);
  const tol = roundMm(r.tolerance);
  const unc = roundMm(r.uncertainty);
  const verdict: Analysis['verdict'] =
    roundMm(absDelta + unc) <= tol ? '合格' : roundMm(absDelta - unc) > tol ? '超差' : '待复核';

  const programIssue = roundMm(r.program - nominal) !== 0;
  const offsetIssue = r.offset === null ? null : roundMm(r.offset) !== 0;
  const restoreProgram = r.offset === null ? null : roundMm(sign * (nominal + r.offset));
  const restoreOffset = roundMm(sign * r.program);
  const restoreBoth = roundMm(r.target);

  const consistent = predicted !== null && roundMm(Math.abs(value - predicted)) <= unc;
  const traceable = r.offset !== null && consistent;

  let cause: string;
  if (r.offset === null) {
    cause =
      r.part === 'L01'
        ? '待复核，缺少等效直径偏置，可能存在刀补偏置、刀具磨损或测量误差'
        : '待复核，缺少工件零点，可能存在工件零点、刀具补偿或测量误差';
  } else if (!consistent) {
    cause = '待复核，实测值与预测值不符，可能存在刀具磨损、装夹偏差或测量误差';
  } else if (!programIssue && !offsetIssue) {
    cause = '基准正确';
  } else if (programIssue && !offsetIssue) {
    cause = '程序值错误';
  } else if (!programIssue && offsetIssue) {
    cause = r.part === 'L01' ? '等效直径偏置错误' : '工件零点错误';
  } else {
    cause = roundMm(predicted - r.target) === 0 ? '两处偏差抵消' : '两处偏差叠加';
  }

  return {
    value, delta, side, verdict, cause,
    programIssue, offsetIssue, restoreProgram, restoreOffset, restoreBoth, traceable,
  };
}

export function grade(weights: Weights, events: readonly Finding[]): Score {
  let weightSum = 0;
  for (const group of GROUPS) {
    const weight = weights[group];
    checkNonNegative(weight, `weights.${group}`);
    weightSum += weight;
  }
  if (roundMm(weightSum) !== 100) throw new RangeError('weights must sum to 100');

  const seen = new Set<string>();
  const deductions: Weights = { operation: 0, process: 0, dimension: 0, review: 0 };
  const items: Finding[] = [];
  let critical = false;

  for (const event of events) {
    if (!isGroup(event.group)) throw new RangeError('event group is invalid');
    checkNonNegative(event.cost, 'event.cost');
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    deductions[event.group] += event.cost;
    if (event.critical === true) critical = true;
    items.push({ ...event });
  }

  const points: Weights = {
    operation: roundMm(Math.max(0, weights.operation - deductions.operation)),
    process: roundMm(Math.max(0, weights.process - deductions.process)),
    dimension: roundMm(Math.max(0, weights.dimension - deductions.dimension)),
    review: roundMm(Math.max(0, weights.review - deductions.review)),
  };
  const total = roundMm(points.operation + points.process + points.dimension + points.review);
  return { points, total, critical, items };
}
