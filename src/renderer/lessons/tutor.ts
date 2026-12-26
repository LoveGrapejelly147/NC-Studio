export type Facts = {
  part: 'L01' | 'M01';
  verdict: '合格' | '超差' | '待复核';
  programIssue: boolean;
  offsetIssue: boolean | null;
  traceable: boolean;
};

export type LocalTutor = (facts: Readonly<Facts>) => Promise<unknown>;

const DISABLED = '本机讲解已关闭';
const UNAVAILABLE = '本机讲解不可用，仍可查看规则复盘';
const REJECTED = '已忽略不符合只读约定的讲解';
const TIMEOUT_MS = 1500;

function suggestion(topic: string): string | undefined {
  switch (topic) {
    case 'datum':
      return '建议 · 先确认基准面清晰稳定再开始测量';
    case 'tools':
      return '建议 · 核对当前刀号、刀具偏置和测量基准';
    case 'trace':
      return '建议 · 定位加工面对应的程序行，核对零点与刀补记录';
    case 'tolerance':
      return '建议 · 对照图纸公差要求复核判定边界';
    default:
      return undefined;
  }
}

function readReply(reply: unknown): string {
  try {
    if (typeof reply !== 'object' || reply === null) return REJECTED;
    const keys = Reflect.ownKeys(reply);
    if (keys.length !== 1 || keys[0] !== 'topic') return REJECTED;
    const { topic } = reply as { topic?: unknown };
    if (typeof topic !== 'string') return REJECTED;
    return suggestion(topic) ?? REJECTED;
  } catch {
    return REJECTED;
  }
}

export async function explain(
  enabled: boolean,
  facts: Facts,
  local?: LocalTutor,
): Promise<string> {
  if (!enabled) return DISABLED;
  if (typeof local !== 'function') return UNAVAILABLE;

  const payload: Readonly<Facts> = Object.freeze({
    part: facts.part,
    verdict: facts.verdict,
    programIssue: facts.programIssue,
    offsetIssue: facts.offsetIssue,
    traceable: facts.traceable,
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let reply: unknown;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    });
    reply = await Promise.race([
      Promise.resolve().then(() => local(payload)),
      timeout,
    ]);
  } catch {
    return UNAVAILABLE;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  return readReply(reply);
}
