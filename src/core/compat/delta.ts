export interface Delta {
  line: number; column: number; raw: string; from: string; to: string;
  impact: string; source: string; advice: string;
  kind: '含义变化' | '参数差异' | '未支持' | '待核实';
}
