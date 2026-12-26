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
  'overtravel': '核对机床行程、工件零点及刀长。超出行程的轨迹不能用来判断可达性。'
}

export function diagnosticAdvice(d: Diagnostic): string {
  return advice[d.code] ?? (d.code.includes('not-simulated') || d.code.includes('not-converted')
    ? '未建模此项行为，依赖它的轨迹或状态不完整。请核对控制器和功能范围。'
    : d.severity === 'info' ? '' : '请核对本段的指令格式、前一段的模态和控制器设置，修正后重新计算。')
}
