const C = {
  solid: '#1b5064',
  top: '#2b738c',
  side: '#133a49',
  floor: '#216077',
  edge: '#5eead4',
  cyan: '#38bdf8',
  mint: '#6ee7b7',
  white: '#f1f5f9',
} as const;

const fmt = (n: number) => String(Number(n.toFixed(2)));
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function Dim({ x1, y1, x2, y2, out = false }: { x1: number; y1: number; x2: number; y2: number; out?: boolean }) {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const s = out ? -1 : 1;
  const line = out
    ? `M${(x1 - ux * 10).toFixed(1)} ${(y1 - uy * 10).toFixed(1)}L${(x2 + ux * 10).toFixed(1)} ${(y2 + uy * 10).toFixed(1)}`
    : `M${(x1 + ux * 5).toFixed(1)} ${(y1 + uy * 5).toFixed(1)}L${(x2 - ux * 5).toFixed(1)} ${(y2 - uy * 5).toFixed(1)}`;
  const tip = (x: number, y: number, d: number) => {
    const bx = x - ux * d * 6;
    const by = y - uy * d * 6;
    return `M${x.toFixed(1)} ${y.toFixed(1)}L${(bx - uy * 2.3).toFixed(1)} ${(by + ux * 2.3).toFixed(1)}L${(bx + uy * 2.3).toFixed(1)} ${(by - ux * 2.3).toFixed(1)}Z`;
  };
  return (
    <g>
      <path d={line} stroke={C.mint} strokeWidth={1} fill="none" />
      <path d={`${tip(x1, y1, -s)}${tip(x2, y2, s)}`} fill={C.mint} />
    </g>
  );
}

export function Diagram({ part, target }: { part: 'L01' | 'M01'; target: number }) {
  const safe = Number.isFinite(target) ? target : part === 'L01' ? 30 : 5;
  const val = fmt(safe);

  if (part === 'L01') {
    const r = clamp(safe, 8, 40);
    const yt = Number((84 - r).toFixed(1));
    const yb = Number((84 + r).toFixed(1));
    const label = `阶梯轴车削示意 毛坯外径 40 总长 80 右端台阶长 25 目标直径 ${val}`;
    return (
      <svg viewBox="0 0 340 166" width="100%" role="img" aria-label={label} fontFamily="ui-sans-serif, system-ui, sans-serif">
        <path d={`M84 44H194V${yt}H244V${yb}H194V124H84Z`} fill={C.solid} />
        <path d={`M84 44H194V60H84ZM194 ${yt}H244V${(84 - r * 0.6).toFixed(1)}H194Z`} fill={C.top} opacity={0.85} />
        <path d={`M84 44H194V${yt}H244V${yb}H194V124H84ZM194 ${yt}V${yb}`} fill="none" stroke={C.edge} strokeWidth={1.3} strokeLinejoin="round" />
        <path d="M72 84H256" stroke={C.cyan} strokeWidth={0.85} strokeDasharray="10 3 2 3" />
        <path d="M244 18V152" stroke={C.cyan} strokeWidth={0.95} strokeDasharray="4 3" />
        <path d={`M58 44H81M58 124H81M84 127V152M194 26V41M247 ${yt}H272M247 ${yb}H272`} stroke={C.cyan} strokeWidth={0.85} fill="none" />
        <Dim x1={62} y1={44} x2={62} y2={124} />
        <Dim x1={268} y1={yt} x2={268} y2={yb} out={r < 10} />
        <Dim x1={194} y1={30} x2={244} y2={30} />
        <Dim x1={84} y1={148} x2={244} y2={148} />
        <text x={12} y={22} fill={C.white} fontSize={11} fontWeight={600}>阶梯轴轮廓</text>
        <text x={250} y={24} fill={C.white} fontSize={11} fontWeight={600}>Z0 基准</text>
        <text x={56} y={82} fill={C.mint} fontSize={11} fontWeight={600} textAnchor="end">Ø40</text>
        <text x={56} y={97} fill={C.white} fontSize={11} textAnchor="end">毛坯外径</text>
        <text x={276} y={82} fill={C.mint} fontSize={11} fontWeight={600}>Ø{val}</text>
        <text x={276} y={97} fill={C.white} fontSize={11}>目标直径</text>
        <text x={219} y={24} fill={C.mint} fontSize={11} fontWeight={600} textAnchor="middle">25</text>
        <text x={164} y={143} fill={C.mint} fontSize={11} fontWeight={600} textAnchor="middle">80</text>
      </svg>
    );
  }

  const slotD = clamp(safe, 1.5, 18.5) * 2.5;
  const ySlot = Number((74 + slotD).toFixed(1));
  const yBack = Number((ySlot - 20).toFixed(1));
  const cutY = Math.max(74, yBack);
  const cutX = Number((188 + Math.max(0, 20 - slotD) * 1.4).toFixed(1));
  const depthTextY = Number(clamp(74 + slotD / 2 + 4, 82, 118).toFixed(1));
  const label = `方块通槽铣削示意 毛坯 80 乘 60 乘 20 沿 Y 向通槽 宽 24 深 ${val}`;

  return (
    <svg viewBox="0 0 340 166" width="100%" role="img" aria-label={label} fontFamily="ui-sans-serif, system-ui, sans-serif">
      <path d={`M128 ${ySlot}H188V${cutY}L${cutX} ${yBack}H156Z`} fill={C.floor} stroke={C.edge} strokeWidth={0.9} strokeLinejoin="round" />
      <path d={`M128 74L156 54V${yBack}L128 ${ySlot}Z`} fill={C.side} stroke={C.edge} strokeWidth={0.9} strokeLinejoin="round" />
      <path d="M58 74L86 54H156L128 74ZM188 74L216 54H286L258 74Z" fill={C.top} stroke={C.edge} strokeWidth={1} strokeLinejoin="round" />
      <path d="M258 74L286 54V104L258 124Z" fill={C.side} stroke={C.edge} strokeWidth={1} strokeLinejoin="round" />
      <path d={`M58 74H128V${ySlot}H188V74H258V124H58Z`} fill={C.solid} stroke={C.edge} strokeWidth={1.3} strokeLinejoin="round" />
      <path d={`M258 74H286M188 ${ySlot}H286`} stroke={C.cyan} strokeWidth={0.85} strokeDasharray="3 2" opacity={0.8} fill="none" />
      <path d={`M36 74H55M36 124H55M58 127V152M258 127V152M156 26V51M216 26V51M56 71L49 61M84 51L77 41M288 74H301M288 ${ySlot}H301`} stroke={C.cyan} strokeWidth={0.85} fill="none" />
      <Dim x1={42} y1={74} x2={42} y2={124} />
      <Dim x1={58} y1={148} x2={258} y2={148} />
      <Dim x1={156} y1={32} x2={216} y2={32} />
      <Dim x1={51} y1={64} x2={79} y2={44} />
      <Dim x1={296} y1={74} x2={296} y2={ySlot} out={slotD < 18} />
      <text x={12} y={22} fill={C.white} fontSize={11} fontWeight={600}>铣削通槽</text>
      <text x={150} y={26} fill={C.white} fontSize={11} textAnchor="end">槽宽</text>
      <text x={228} y={34} fill={C.white} fontSize={11}>Y 向通槽</text>
      <text x={296} y={50} fill={C.white} fontSize={11}>槽深</text>
      <text x={36} y={103} fill={C.mint} fontSize={11} fontWeight={600} textAnchor="end">20</text>
      <text x={158} y={143} fill={C.mint} fontSize={11} fontWeight={600} textAnchor="middle">80</text>
      <text x={186} y={26} fill={C.mint} fontSize={11} fontWeight={600} textAnchor="middle">24</text>
      <text x={56} y={48} fill={C.mint} fontSize={11} fontWeight={600} textAnchor="end">60</text>
      <text x={301} y={depthTextY} fill={C.mint} fontSize={11} fontWeight={600}>{val}</text>
    </svg>
  );
}
