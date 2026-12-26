import type { Summary as PrintData } from './Review'

function clean(v: string): string {
  return v.replace(/\r\n|[\r\n\u2028\u2029\t]/g, ' ').replace(/[<>]/g, (c) => (c === '<' ? '＜' : '＞')).replace(/\s+/g, ' ').trim();
}
function text(v: string): string {
  const s = clean(v);
  return s.length > 0 ? s : '待查';
}
function fmt(x: number): string {
  if (!Number.isFinite(x)) return '待查';
  if (Math.abs(x) >= 1e15) return x.toString();
  const r = Math.round(x * 1e6);
  const y = r === 0 ? 0 : r / 1e6;
  const s = y.toFixed(6);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}
function signed(x: number): string {
  const s = fmt(x);
  return s === '待查' || x <= 0 ? s : `+${s}`;
}
function processText(d: PrintData): string {
  if (d.critical && d.pending) return '联锁违规，未通过，尺寸待复核';
  if (d.critical) return '联锁违规，未通过';
  if (d.pending) return '暂定，待复核';
  return d.deductions.length ? '查看分项扣分' : '全部达标';
}

export function formatReport(data: PrintData): string {
  const low = data.target - data.tolerance;
  const high = data.target + data.tolerance;
  const interval = Number.isFinite(low) && Number.isFinite(high) ? `${fmt(low)} mm 至 ${fmt(high)} mm` : '待查';
  const max = data.groups.reduce((a, g) => a + g.max, 0);
  const grade = data.groups.length > 0 && Number.isFinite(max) && max > 0 ? `总成绩 ${fmt(data.total)} / ${fmt(max)}` : `总成绩 ${fmt(data.total)}`;
  const offsetLabel = data.part === 'L01' ? '等效直径偏置' : 'G54 Z 相对偏移';
  const offsetText = data.offset === null ? '待查' : fmt(data.offset);
  const groups = data.groups.length > 0 ? data.groups.map((g) => `${text(g.name)} ${fmt(g.earned)} / ${fmt(g.max)}`) : ['无'];
  const deductions = data.deductions.length > 0 ? data.deductions.map((d) => `${text(d.id)} ${text(d.label)}，扣分 ${fmt(d.cost)}，修正 ${text(d.fix)}`) : ['无'];
  const lines: string[] = [
    '教学报告',
    `标题 ${text(data.title)}`,
    '一、基本信息',
    `版本 ${fmt(data.revision)}`,
    `时间 ${text(data.time)}`,
    `模式 ${text(data.mode)}`,
    `零件 ${text(data.part)}`,
    `规则 ${text(data.rule)}`,
    `基准 ${text(data.datum)}`,
    '二、测量与判定',
    `目标值 ${fmt(data.target)} mm`,
    `公差 ${fmt(data.tolerance)} mm`,
    `允许区间 ${interval}`,
    `测量值 ${fmt(data.value)} mm ± ${fmt(data.uncertainty)} mm`,
    `有符号偏差 ${signed(data.delta)} mm`,
    ...(data.side === null ? [] : ['单边偏差 '+signed(data.side)+' mm']),
    '符号说明 直径偏差为正值表示直径偏大，槽深偏差为负值表示槽深偏小。',
    `过程判定 ${processText(data)}`,
    '尺寸判定 '+text(data.verdict),
    '三、程序与偏移',
    `程序值 ${fmt(data.program)}`,
    `${offsetLabel} ${offsetText}`,
    `源行 零件 ${text(data.part)} 第 ${fmt(data.line)} 行，原文 ${text(data.raw)}`,
    '四、成绩与扣分',
    grade,
    '分组成绩',
    ...groups,
    '扣分项',
    ...deductions,
    '五、原因与改进',
    `原因分析 ${text(data.cause)}`,
    `学生反思 ${text(data.reflection)}`,
    `解决方案 ${text(data.solution)}`,
    '六、教学声明',
    '教学声明 本报告仅用于教学练习，不构成生产或检验依据。',
  ];
  return lines.join('\r\n') + '\r\n';
}
