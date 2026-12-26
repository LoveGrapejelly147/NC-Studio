import { useState } from 'react';

export type Lesson = {
  id: string; version: number; part: 'L01' | 'M01';
  title: string; drawing: string; stock: string; operations: string; tools: string;
  hint: string; datum: string; steps: string[]; reflection: string; solution: string;
  target: number; tolerance: number;
  weights: { operation: number; process: number; dimension: number; review: number };
};

type DraftKey =
  | 'title' | 'drawing' | 'stock' | 'operations' | 'tools' | 'datum'
  | 'hint' | 'reflection' | 'solution' | 'target' | 'tolerance'
  | 'operation' | 'process' | 'dimension' | 'review';
type Draft = Record<DraftKey, string>;

const MAX_TITLE = 48;
const MAX_TEXT = 400;

function parseFinite(raw: string): number | null {
  const s = raw.trim();
  const n = s ? Number(s) : Number.NaN;
  return Number.isFinite(n) ? (n === 0 ? 0 : n) : null;
}
function parseWeight(raw: string): number | null {
  const n = parseFinite(raw);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
}

function parseTools(raw: string): { value: string } | { error: string } {
  const s = raw.trim();
  if (!s) return { error: '请填写允许刀具' };
  if (s.length > MAX_TEXT) return { error: `允许刀具不能超过 ${MAX_TEXT} 字` };
  const items = s.split(/[,，]/).map((item) => item.trim().toUpperCase());
  if (items.some((item) => !/^T[1-9]\d*$/.test(item))) {
    return { error: '允许刀具格式须为 T1,T2 等编号并用逗号分隔' };
  }
  if (new Set(items).size !== items.length) return { error: '允许刀具编号不能重复' };
  return { value: items.join(',') };
}

function validateDraft(lesson: Lesson, draft: Draft): { value: Lesson } | { error: string } {
  const textChecks: readonly [string, string, number][] = [
    [draft.title, '题目名称', MAX_TITLE], [draft.drawing, '标注与题图', MAX_TEXT],
    [draft.stock, '毛坯描述', MAX_TEXT], [draft.datum, '工艺基准', MAX_TEXT],
    [draft.operations, '加工工序', MAX_TEXT], [draft.hint, '加工提示', MAX_TEXT],
    [draft.reflection, '课后反思', MAX_TEXT], [draft.solution, '参考方案', MAX_TEXT],
  ];
  for (const [raw, label, max] of textChecks) {
    const val = raw.trim();
    if (!val) return { error: `请填写${label}` };
    if (val.length > max) return { error: `${label}不能超过 ${max} 字` };
  }
  const tools = parseTools(draft.tools);
  if ('error' in tools) return tools;

  const maxTarget = lesson.part === 'L01' ? 40 : 20;
  const target = parseFinite(draft.target);
  if (target === null || target <= 0 || target > maxTarget) {
    return { error: `目标尺寸（${lesson.part === 'L01' ? '直径' : '深度'}）须大于 0 且不超过 ${maxTarget} mm` };
  }
  const tolerance = parseFinite(draft.tolerance);
  if (tolerance === null || tolerance < 0 || tolerance >= target) {
    return { error: '尺寸公差须为不小于 0 且小于目标尺寸的数值' };
  }

  const operation = parseWeight(draft.operation);
  const process = parseWeight(draft.process);
  const dimension = parseWeight(draft.dimension);
  const review = parseWeight(draft.review);
  if (operation === null || process === null || dimension === null || review === null) {
    return { error: '四项评分权重均须为非负整数' };
  }
  if (operation + process + dimension + review !== 100) {
    return { error: '四项评分权重之和必须等于 100' };
  }

  return {
    value: {
      id: lesson.id, version: lesson.version, part: lesson.part,
      title: draft.title.trim(), drawing: draft.drawing.trim(), stock: draft.stock.trim(),
      operations: draft.operations.trim(), tools: tools.value, hint: draft.hint.trim(),
      datum: draft.datum.trim(), steps: [...lesson.steps],
      reflection: draft.reflection.trim(), solution: draft.solution.trim(),
      target, tolerance, weights: { operation, process, dimension, review },
    },
  };
}

export function Author({ lesson, onSave, onCancel }: {
  lesson: Lesson; onSave: (draft: Lesson, asCopy: boolean) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => ({
    title: lesson.title, drawing: lesson.drawing, stock: lesson.stock,
    operations: lesson.operations, tools: lesson.tools, datum: lesson.datum,
    hint: lesson.hint, reflection: lesson.reflection, solution: lesson.solution,
    target: String(lesson.target), tolerance: String(lesson.tolerance),
    operation: String(lesson.weights.operation), process: String(lesson.weights.process),
    dimension: String(lesson.weights.dimension), review: String(lesson.weights.review),
  }));
  const [error, setError] = useState('');


  const setField = (key: DraftKey, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (error) setError('');
  };

  const submit = (asCopy: boolean) => {

    const result = validateDraft(lesson, draft);
    if ('error' in result) { setError(result.error); return; }
    setError('');

    onSave(result.value, asCopy);
  };

  return (
    <form className="lc-author" onSubmit={(e) => { e.preventDefault(); submit(false); }} noValidate>
      <fieldset>
        <legend>基础信息与题图</legend>
        <p>零件 {lesson.part} 当前版本 v{lesson.version}</p>
        <label>题目名称<input type="text" maxLength={MAX_TITLE} value={draft.title} onChange={(e) => setField('title', e.target.value)} /></label>
        <label>标注与题图<textarea maxLength={MAX_TEXT} value={draft.drawing} onChange={(e) => setField('drawing', e.target.value)} /></label>
        <label>毛坯描述<input type="text" maxLength={MAX_TEXT} value={draft.stock} onChange={(e) => setField('stock', e.target.value)} /></label>
        <label>工艺基准<input type="text" maxLength={MAX_TEXT} value={draft.datum} onChange={(e) => setField('datum', e.target.value)} /></label>
      </fieldset>
      <fieldset>
        <legend>工序与刀具要求</legend>
        <label>加工工序<textarea maxLength={MAX_TEXT} value={draft.operations} onChange={(e) => setField('operations', e.target.value)} /></label>
        <label>允许刀具<input type="text" maxLength={MAX_TEXT} placeholder="例如 T1,T2" value={draft.tools} onChange={(e) => setField('tools', e.target.value)} /></label>
        <p>固定步骤（按零件只读）</p>
        <ol>{lesson.steps.map((step, i) => <li key={`${i}-${step}`}>{step}</li>)}</ol>
      </fieldset>
      <fieldset>
        <legend>尺寸目标与评分权重</legend>
        <label>目标尺寸 (mm)<input type="number" step="any" value={draft.target} onChange={(e) => setField('target', e.target.value)} /></label>
        <label>尺寸公差 (mm)<input type="number" step="any" value={draft.tolerance} onChange={(e) => setField('tolerance', e.target.value)} /></label>
        <label>操作与装夹权重<input type="number" step="1" value={draft.operation} onChange={(e) => setField('operation', e.target.value)} /></label>
        <label>程序与补偿权重<input type="number" step="1" value={draft.process} onChange={(e) => setField('process', e.target.value)} /></label>
        <label>尺寸精度权重<input type="number" step="1" value={draft.dimension} onChange={(e) => setField('dimension', e.target.value)} /></label>
        <label>复盘总结权重<input type="number" step="1" value={draft.review} onChange={(e) => setField('review', e.target.value)} /></label>
      </fieldset>
      <fieldset>
        <legend>教学提示与参考方案</legend>
        <label>加工提示<textarea maxLength={MAX_TEXT} value={draft.hint} onChange={(e) => setField('hint', e.target.value)} /></label>
        <label>课后反思<textarea maxLength={MAX_TEXT} value={draft.reflection} onChange={(e) => setField('reflection', e.target.value)} /></label>
        <label>参考方案<textarea maxLength={MAX_TEXT} value={draft.solution} onChange={(e) => setField('solution', e.target.value)} /></label>
      </fieldset>
      {error ? <p className="lc-error" role="alert">{error}</p> : null}
      <footer className="lc-actions">
        <button type="submit" className="lc-primary">保存新版本</button>
        <button type="button" onClick={() => submit(true)}>另存为新题</button>
        <button type="button" onClick={onCancel}>取消</button>
      </footer>
    </form>
  );
}
