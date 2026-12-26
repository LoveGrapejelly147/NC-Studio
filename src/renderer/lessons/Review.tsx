import './review.css'
export type Summary = {
  title: string;
  revision: number;
  part: 'L01' | 'M01';
  mode: string;
  time: string;
  rule: string;
  value: number;
  target: number;
  tolerance: number;
  uncertainty: number;
  delta: number;
  side: number | null;
  cause: string;
  verdict: string;
  program: number;
  offset: number | null;
  line: number;
  raw: string;
  datum: string;
  total: number;
  critical: boolean;
  pending: boolean;
  groups: { name: string; earned: number; max: number }[];
  deductions: { id: string; cost: number; label: string; fix: string }[];
  solution: string;
  reflection: string;
};

type VerdictTone = 'ok' | 'warn' | 'danger' | 'neutral';

function clampPct(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, (value / max) * 100));
}

function formatScore(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  return Number.isInteger(normalized)
    ? String(normalized)
    : normalized.toFixed(1).replace(/\.0$/, '');
}

function formatMetric(value: number, digits = 3): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  return normalized.toFixed(digits);
}

function formatSigned(value: number, digits = 3): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  if (Math.abs(value) < 1e-9) {
    return (0).toFixed(digits);
  }
  const prefix = value > 0 ? '+' : '-';
  return `${prefix}${Math.abs(value).toFixed(digits)}`;
}

function resolveVerdictTone(
  verdict: string,
  critical: boolean,
  pending: boolean,
): VerdictTone {
  if (critical) {
    return 'danger';
  }
  const text = verdict.trim();
  const upper = text.toUpperCase();
  if (
    text.includes('超差') ||
    text.includes('不合格') ||
    text.includes('未通过') ||
    text.includes('否决') ||
    text.includes('失败') ||
    text.includes('报废') ||
    upper.includes('FAIL') ||
    upper.includes('NG')
  ) {
    return 'danger';
  }
  if (
    pending ||
    text.includes('待') ||
    text.includes('暂') ||
    text.includes('临界') ||
    text.includes('警戒') ||
    upper.includes('WARN') ||
    upper.includes('PENDING')
  ) {
    return 'warn';
  }
  if (
    text.includes('合格') ||
    text.includes('通过') ||
    text.includes('达标') ||
    text.includes('正常') ||
    upper.includes('PASS') ||
    upper.includes('OK')
  ) {
    return 'ok';
  }
  return 'neutral';
}

export function Review({
  data,
  jump,
  compare,
}: {
  data: Summary;
  jump: () => void;
  compare: () => void;
}) {
  const groupMaxSum = data.groups.reduce(
    (sum, group) => sum + (Number.isFinite(group.max) && group.max > 0 ? group.max : 0),
    0,
  );
  const maxTotal = groupMaxSum > 0 ? groupMaxSum : 100;
  const totalPct = clampPct(data.total, maxTotal);
  const isPassingScore = data.verdict === '合格';
  const overallSuccess = !data.critical && !data.pending && isPassingScore && data.deductions.length === 0;

  const isDiameter = data.part === 'L01';
  const showSingleSide = isDiameter && data.side !== null;
  const partName = isDiameter ? '车削' : '铣削';
  const programIssue = data.deductions.some(d=>d.id==='program');
  const offsetIssue = data.deductions.some(d=>d.id==='offset');
  const offsetLabel = isDiameter ? '等效直径偏置' : 'G54 Z 偏移';
  const canJump = Number.isInteger(data.line) && data.line > 0;
  const lineTag = canJump ? `L${data.line}` : 'L—';

  const verdictTone = resolveVerdictTone(data.verdict, false, false);
  const outOfTol = data.verdict === '超差';

  const totalDeductionCost = data.deductions.reduce(
    (sum, item) => sum + (Number.isFinite(item.cost) ? Math.abs(item.cost) : 0),
    0,
  );

  const headerClass = [
    'lr-header',
    data.critical ? 'lr-header-critical' : '',
    data.pending ? 'lr-header-pending' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const scoreValueClass = data.critical
    ? 'lr-score-value lr-score-value-danger'
    : data.pending
      ? 'lr-score-value lr-score-value-warn'
      : isPassingScore
        ? 'lr-score-value'
        : 'lr-score-value lr-score-value-danger';

  const meterFillClass = [
    'lr-meter-fill',
    data.critical
      ? 'lr-meter-fill-danger'
      : data.pending
        ? 'lr-meter-fill-warn'
        : isPassingScore
          ? ''
          : 'lr-meter-fill-danger',
    data.pending ? 'lr-meter-fill-pending' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const primaryBadgeText = data.critical ? '联锁违规 · 未通过' : data.pending ? '待复核' : overallSuccess ? '全部达标' : '查看扣分';

  const primaryBadgeClass = data.critical
    ? 'lr-badge lr-badge-danger'
    : data.pending
      ? 'lr-badge lr-badge-warn'
      : overallSuccess
        ? 'lr-badge lr-badge-ok'
        : 'lr-badge lr-badge-warn';

  const verdictBadgeClass =
    verdictTone === 'danger'
      ? 'lr-badge lr-badge-danger'
      : verdictTone === 'warn'
        ? 'lr-badge lr-badge-warn'
        : verdictTone === 'ok'
          ? 'lr-badge lr-badge-ok'
          : 'lr-badge';

  return (
    <section className="lr-root" aria-label="实训成绩与证据复核">


      <header className={headerClass}>
        <div className="lr-header-top">
          <div className="lr-title-block">
            <h2 className="lr-title">{data.title}</h2>
            <div className="lr-meta-row">
              <span className="lr-meta-chip lr-meta-chip-part">
                {data.part} {partName}
              </span>
              <span className="lr-meta-chip">第 {data.revision} 版</span>
              {data.mode.trim() !== '' && (
                <span className="lr-meta-chip">{data.mode}</span>
              )}
              {data.rule.trim() !== '' && (
                <span className="lr-meta-chip">{data.rule}</span>
              )}
              {data.time.trim() !== '' && (
                <span className="lr-meta-chip">{data.time}</span>
              )}
            </div>
          </div>

          <div className="lr-score-block">
            <div className="lr-score-line">
              <span className={scoreValueClass}>{formatScore(data.total)}</span>
              <span className="lr-score-max">/ {formatScore(maxTotal)} 分</span>
            </div>
            <div className="lr-badge-row">
              <span className={primaryBadgeClass}>{primaryBadgeText}</span>
              {data.pending && (
                <span className="lr-badge lr-badge-warn">暂定待复核</span>
              )}
            </div>
          </div>
        </div>

        <div
          className="lr-meter"
          role="progressbar"
          aria-label="总分进度"
          aria-valuenow={Math.round(data.total)}
          aria-valuemin={0}
          aria-valuemax={Math.round(maxTotal)}
        >
          <div className={meterFillClass} style={{ width: `${totalPct}%` }} />
        </div>

        {(data.critical || data.pending) && (
          <div className="lr-alerts">
            {data.critical && (
              <div className="lr-alert lr-alert-danger" role="status">
                本次触发联锁违规，其他分数不能抵消。
              </div>
            )}
            {data.pending && (
              <div className="lr-alert lr-alert-warn" role="status">
                证据或精度不足，请交教师复核。
              </div>
            )}
          </div>
        )}
      </header>

      <section className="lr-section" aria-label="分项得分">
        <div className="lr-section-head">
          <h3 className="lr-section-title">
            <span className="lr-section-dot" aria-hidden="true" />
            分项得分
          </h3>
          <span className="lr-meta-chip">
            共 {data.groups.length} 项
          </span>
        </div>

        <div className="lr-groups-grid">
          {data.groups.map((group, index) => {
            const pct = clampPct(group.earned, group.max);
            const fillClass =
              pct >= 80
                ? 'lr-group-fill'
                : pct >= 50
                  ? 'lr-group-fill lr-group-fill-warn'
                  : 'lr-group-fill lr-group-fill-danger';
            return (
              <div className="lr-group-card" key={`${group.name}-${index}`}>
                <div className="lr-group-top">
                  <span className="lr-group-name">{group.name}</span>
                  <span className="lr-group-score">
                    {formatScore(group.earned)} / {formatScore(group.max)}
                  </span>
                </div>
                <div
                  className="lr-group-bar"
                  role="progressbar"
                  aria-label={`${group.name}得分进度`}
                  aria-valuenow={Math.round(pct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className={fillClass} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="lr-section" aria-label="实测与偏差证据">
        <div className="lr-section-head">
          <h3 className="lr-section-title">
            <span className="lr-section-dot" aria-hidden="true" />
            实测与偏差证据
          </h3>
          {data.rule.trim() !== '' && (
            <span className="lr-meta-chip">{data.rule}</span>
          )}
        </div>

        <div className="lr-table-wrap">
          <table className="lr-table">
            <thead className="lr-thead">
              <tr className="lr-tr">
                <th className="lr-th" scope="col">目标与公差</th>
                <th className="lr-th" scope="col">实测与不确定度</th>
                <th className="lr-th" scope="col">带符号偏差</th>
                {showSingleSide && (
                  <th className="lr-th" scope="col">单边偏差</th>
                )}
                <th className="lr-th" scope="col">判定</th>
              </tr>
            </thead>
            <tbody className="lr-tbody">
              <tr className="lr-tr">
                <td className="lr-td">
                  {formatMetric(data.target)} ± {formatMetric(data.tolerance)}
                  <span className="lr-unit">mm</span>
                </td>
                <td className="lr-td">
                  {formatMetric(data.value)} ± {formatMetric(data.uncertainty)}
                  <span className="lr-unit">mm</span>
                </td>
                <td
                  className={
                    outOfTol || data.critical
                      ? 'lr-td lr-delta-danger'
                      : 'lr-td lr-delta-ok'
                  }
                >
                  {formatSigned(data.delta)}
                  <span className="lr-unit">mm</span>
                </td>
                {showSingleSide && data.side !== null && (
                  <td className="lr-td">
                    {formatSigned(data.side)}
                    <span className="lr-unit">mm</span>
                  </td>
                )}
                <td className="lr-td">
                  <span className={verdictBadgeClass}>{data.verdict}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="lr-cause-box">
          <span className="lr-cause-label">成因分析</span>
          <p className="lr-cause-text">
            {data.cause.trim() !== '' ? data.cause : '暂无成因说明'}
          </p>
        </div>
      </section>

      <section className="lr-section" aria-label="程序溯源与偏置">
        <div className="lr-section-head">
          <h3 className="lr-section-title">
            <span className="lr-section-dot" aria-hidden="true" />
            程序溯源与偏置
          </h3>
          <div className="lr-actions">
            <button
              type="button"
              className="lr-btn lr-btn-primary"
              disabled={!canJump}
              onClick={() => {
                if (canJump) {
                  jump();
                }
              }}
            >
              定位源行
            </button>
            <button
              type="button"
              className="lr-btn"
              onClick={() => {
                compare();
              }}
            >
              对照重算
            </button>
          </div>
        </div>

        <dl className="lr-kv-grid">
          <div className="lr-kv-item">
            <dt className="lr-kv-key">程序源行</dt>
            <dd className="lr-kv-val">{canJump ? lineTag : '行号未知'}</dd>
          </div>
          <div className="lr-kv-item" data-issue={programIssue || undefined}>
            <dt className="lr-kv-key">编程值{programIssue && " · 异常"}</dt>
            <dd className="lr-kv-val">
              {formatMetric(data.program)}
              <span className="lr-unit">mm</span>
            </dd>
          </div>
          <div className="lr-kv-item" data-issue={offsetIssue || undefined}>
            <dt className="lr-kv-key">{offsetLabel}{offsetIssue && " · 异常"}</dt>
            <dd className="lr-kv-val">
              {data.offset !== null ? (
                <>
                  {formatSigned(data.offset)}
                  <span className="lr-unit">mm</span>
                </>
              ) : (
                '未设置'
              )}
            </dd>
          </div>
          <div className="lr-kv-item">
            <dt className="lr-kv-key">坐标基准</dt>
            <dd className="lr-kv-val">
              {data.datum.trim() !== '' ? data.datum : '未指定'}
            </dd>
          </div>
        </dl>

        <div className="lr-code-box" data-issue={programIssue || undefined}>
          <span
            className={
              canJump ? 'lr-code-line' : 'lr-code-line lr-code-line-muted'
            }
          >
            {lineTag}
          </span>
          <code className="lr-code-raw">
            {data.raw.trim() !== '' ? data.raw : '无源程序行内容'}
          </code>
        </div>
      </section>

      <section className="lr-section" aria-label="扣分明细">
        <div className="lr-section-head">
          <h3 className="lr-section-title">
            <span className="lr-section-dot" aria-hidden="true" />
            扣分明细
          </h3>
          <div className="lr-badge-row">
            <span className="lr-meta-chip">共 {data.deductions.length} 项</span>
            {data.deductions.length > 0 && (
              <span className="lr-badge lr-badge-danger">
                累计扣 {formatScore(totalDeductionCost)} 分
              </span>
            )}
          </div>
        </div>

        {data.deductions.length === 0 ? (
          <div className="lr-empty">本次实训无扣分记录</div>
        ) : (
          <ul className="lr-deduction-list">
            {data.deductions.map((item, index) => (
              <li
                className="lr-deduction-item"
                key={`${item.id}-${index}`}
              >
                <div className="lr-deduction-top">
                  <div className="lr-deduction-main">
                    <span className="lr-deduction-id">{item.id}</span>
                    <span className="lr-deduction-label">{item.label}</span>
                  </div>
                  <span className="lr-deduction-cost">
                    -{formatScore(Math.abs(item.cost))} 分
                  </span>
                </div>
                <div className="lr-deduction-fix">
                  <span className="lr-fix-tag">修正建议</span>
                  <span className="lr-fix-text">{item.fix}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="lr-dual-grid">
        <article className="lr-note-card" aria-label="学生反思">
          <h3 className="lr-section-title">
            <span className="lr-section-dot" aria-hidden="true" />
            学生反思
          </h3>
          {data.reflection.trim() !== '' ? (
            <p className="lr-note-body">{data.reflection}</p>
          ) : (
            <p className="lr-note-empty">暂未填写学生反思</p>
          )}
        </article>

        <article
          className="lr-note-card lr-note-card-solution"
          aria-label="标准解法"
        >
          <h3 className="lr-section-title">
            <span className="lr-section-dot" aria-hidden="true" />
            标准解法
          </h3>
          {data.solution.trim() !== '' ? (
            <p className="lr-note-body">{data.solution}</p>
          ) : (
            <p className="lr-note-empty">暂无标准解法说明</p>
          )}
        </article>
      </div>
    </section>
  );
}
