import type { Diagnostic } from '@core/index'

// Teaching hints reviewed against interpreter behaviour. A warning need not halt execution.
const advice: Partial<Record<Diagnostic['code'], string>> = {
  'offset-number-too-large': '请按控制器配置检查刀补寄存器范围。此段超出允许的偏置号，无法执行换刀。',
  'arc-radius-too-small': '检查圆弧 R 是否不小于弦长的一半。此段圆弧及后续轮廓无法确认。',
  'arc-start-equals-end': '核对起点和终点。用 R 无法唯一确定整圆，请按所选平面检查圆心参数。',
  'arc-center-missing': '检查圆弧是否给出 R 或所选平面的 I、J、K 圆心信息。缺少圆心将影响轮廓。',
  'arc-end-off-circle': '核对终点与圆心距离是否等于起点半径。圆弧及相邻轮廓可能变形。',
  'arc-plane-axis': '检查当前平面选择及参与轴，错误的轴会导致圆弧路径不完整。',
  'arc-negative-radius': '检查车削半径坐标与旋转轴的位置，跨轴部分的切削结果不可靠。',
  'unknown-g-code': '核对控制系统和 G 代码。此指令未执行，后续刀路和尺寸不能据此判定。',
  'unknown-m-code': '核对机型与 M 代码。该功能未执行，后续机床状态可能不完整。',
  'function-not-simulated': '当前功能未模拟。请核对控制器配置，依赖该功能的状态与切削结果无法确认。',
  'cycle-not-simulated': '此循环未模拟，去料结果缺少这一工序。请检查循环格式或改用已支持的功能。',
  'tool-radius-unknown': '刀库缺少刀号或半径。核对 T 号与刀具尺寸，否则轮廓和过切判断不可靠。',
  'work-offset-not-set': '检查工件偏置表，未设的坐标系可能导致切削位置偏移。',
  'length-offset-mismatch': '核对 H 号及刀具实测长度。偏差会使刀尖偏离编程点，影响切深。',
  'cycle-pq-missing': '检查 P、Q 是否指向完整的轮廓范围。缺失时本次循环无法完成。',
  'cycle-depth-invalid': '检查切深、螺纹高度或走刀次数。当前循环的加工结果不完整。',
  'cycle-sequence-missing': '核对 P、Q 与程序中的 N 段号，循环缺少对应轮廓。',
  'peck-q-missing': '检查每次啄钻深度 Q。缺少有效步长时不能确认啄钻轨迹。',
  // DSH's milling suggestions, checked against the actual control and revised
  // for feed modes, the simplified lathe cycles and the simulated timing fallback.
  'length-comp-off': '未启用 G43，仿真刀尖可能低于编程点。H 是刀长偏置寄存器号，请核对该寄存器值和量规长度。',
  'feed-undefined': '切削段缺少有效进给，轨迹可能在此中断。请检查 F 值和控制器的进给方式。',
  'comp-start-on-arc': '在圆弧段建立或取消刀补，补偿刀路可能异常或中断。请检查起止段的 G00/G01 及 G41/G42 位置。',
  'comp-active-at-tool-change': '换刀时刀补仍开启，仿真可能沿用旧刀具半径。请检查换刀前的 G40 与当前 D 偏置。',
  'tool-larger-than-arc': '刀具半径不小于凹圆弧半径，可能过切或无法生成该圆弧。请核对刀具半径与圆弧 R。',
  'comp-gouge-line': '刀补后直线段有过切风险。请检查短线段与相邻转角、刀具半径及 D 偏置。',
  'comp-gouge-arc': '补偿后的圆弧可能过切。请检查圆弧 R、相邻轮廓与刀具半径及 D 偏置。',
  'comp-zero-radius': '刀具半径为 0，G41/G42 可能不产生偏置，刀心与轮廓重合。请检查刀具库半径及 D 偏置。',
  'comp-switch-without-g40': '未用 G40 就切换 G41/G42，仿真刀路可能跳变或中断。请检查切换前的 G40 与当前补偿方向。',
  'spindle-not-running': '主轴停转时无法换算每转进给。仿真时间按替代速度估算，请核对 S、F 与主轴状态。',
  'comp-plane-change': '刀补开启时切换加工平面，仿真刀路可能错位或中断。请检查换平面前的 G40 与 G17/G18/G19。',
  'comp-no-solution': '该转角无法生成刀补交点，仿真可能缺少转角刀路或中断。请检查相邻轮廓几何与刀具半径（D 偏置）。',
  'cycle-in-comp': '刀补开启时执行固定循环，仿真循环刀路可能异常或中断。请检查循环前的 G40 与 G41/G42 状态。',
  'cycle-simplified': '车削循环按简化路径显示，省略啄式分次进给。请核对循环分段参数，不能据此判断逐刀时间。',
  'overtravel': '核对机床行程、工件零点及刀长。超出行程的轨迹不能用来判断可达性。'
}

export function diagnosticAdvice(d: Diagnostic): string {
  return advice[d.code] ?? (d.code.includes('not-simulated') || d.code.includes('not-converted')
    ? '未建模此项行为，依赖它的轨迹或状态不完整。请核对控制器和功能范围。'
    : d.severity === 'info' ? '' : '请核对本段的指令格式、前一段的模态和控制器设置，修正后重新计算。')
}
