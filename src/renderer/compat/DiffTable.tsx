import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';

import type {Delta} from '../../core/compat/delta'
type Kind = Delta['kind'];
type Filter = '全部' | Kind;

const PAGE_SIZE = 50;
const FILTERS: readonly Filter[] = ['全部', '含义变化', '参数差异', '未支持', '待核实'];
const HEADERS = ['位置', '类别', '原词', '变更前', '变更后', '影响', '依据', '建议'] as const;
const KIND_CLASS: Record<Kind, string> = { 含义变化: 'ncd-kind-meaning', 参数差异: 'ncd-kind-param', 未支持: 'ncd-kind-unsupported', 待核实: 'ncd-kind-verify' };
const hasKind = (k: Kind): boolean => Object.prototype.hasOwnProperty.call(KIND_CLASS, k);
const toPos = (n: number): number => (Number.isFinite(n) ? Math.max(1, Math.trunc(n)) : 1);

export function DiffTable({ rows, onJump }: { rows: readonly Delta[]; onJump: (line: number, column: number) => void }): ReactElement {
  const [filter, setFilter] = useState<Filter>('全部');
  const [page, setPage] = useState(1);
  const [prevRows, setPrevRows] = useState(rows);
  if (prevRows !== rows) { setPrevRows(rows); setPage(1); }

  const counts = useMemo<Record<Filter, number>>(() => {
    const map: Record<Filter, number> = { 全部: rows.length, 含义变化: 0, 参数差异: 0, 未支持: 0, 待核实: 0 };
    for (const row of rows) if (hasKind(row.kind)) map[row.kind] += 1;
    return map;
  }, [rows]);

  const filtered = useMemo(() => (filter === '全部' ? rows : rows.filter((r) => r.kind === filter)), [rows, filter]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(start, start + PAGE_SIZE);

  return (
    <section className="ncd-root" aria-label="NC 代码差异对比">
      <div className="ncd-toolbar">
        <div className="ncd-filters" role="group" aria-label="差异分类筛选">
          {FILTERS.map((key) => (
            <button key={key} type="button" className={filter === key ? 'ncd-filter ncd-filter-active' : 'ncd-filter'} aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(1); }}>
              <span className="ncd-filter-label">{key}</span>
              <span className="ncd-count">{counts[key]}</span>
            </button>
          ))}
        </div>
        <p className="ncd-summary" aria-live="polite">显示 {filtered.length} 条 共 {rows.length} 条</p>
      </div>
      <div className="ncd-table-wrap">
        <table className="ncd-table">
          <caption className="ncd-caption">NC 词汇变更前后对照表</caption>
          <thead><tr>{HEADERS.map((h) => <th key={h} scope="col" className="ncd-th">{h}</th>)}</tr></thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr><td colSpan={8} className="ncd-empty">暂无符合条件的差异记录</td></tr>
            ) : pageRows.map((row, idx) => {
              const line = toPos(row.line);
              const col = toPos(row.column);
              const kindCls = hasKind(row.kind) ? KIND_CLASS[row.kind] : 'ncd-kind-other';
              return (
                <tr key={`${start + idx}-${line}-${col}-${row.kind}`} className="ncd-row">
                  <td className="ncd-loc"><button type="button" className="ncd-jump" aria-label={`跳转到第 ${line} 行第 ${col} 列`} onClick={() => onJump(line, col)}>{`${line}:${col}`}</button></td>
                  <td className="ncd-cell-kind"><span className={`ncd-kind ${kindCls}`}>{row.kind}</span></td>
                  <td className="ncd-cell-raw"><code className="ncd-raw">{row.raw}</code></td>
                  <td className="ncd-from">{row.from}</td>
                  <td className="ncd-to">{row.to}</td>
                  <td className="ncd-impact">{row.impact}</td>
                  <td className="ncd-source">{row.source}</td>
                  <td className="ncd-advice">{row.advice}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <nav className="ncd-pager" aria-label="差异表分页">
          <button type="button" className="ncd-page-btn" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>上一页</button>
          <span className="ncd-page-info">第 {safePage} / {totalPages} 页</span>
          <button type="button" className="ncd-page-btn" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)}>下一页</button>
        </nav>
      )}
    </section>
  );
}
