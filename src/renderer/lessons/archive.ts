const VERSION = 1;
const MAX_ROWS = 500;
const MAX_UTF16 = 4_000_000;
const QUOTA_RE = /quota|exceeded|storage.*full|空间不足|配额/i;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function storageError(err: unknown, op: "读取" | "写入"): Error {
  const rec = isObj(err) ? err : null;
  const name = rec && typeof rec["name"] === "string" ? rec["name"] : "";
  const msg = rec && typeof rec["message"] === "string" ? rec["message"] : typeof err === "string" ? err : "";
  const code = rec ? rec["code"] : undefined;
  const quota =
    name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    code === 22 || code === 1014 || QUOTA_RE.test(`${name} ${msg}`);
  if (quota) return new Error("本地存储空间不足，无法保存归档记录，请先导出当前数据并清理空间");
  return new Error(`本地存储访问被拒绝或不可用，无法${op}归档记录，请检查存储权限并及时导出备份数据`);
}

function isValid<T extends { id: string }>(validate: (x: unknown) => x is T, v: unknown): v is T {
  try {
    return validate(v) && typeof v.id === "string" && v.id.trim().length > 0;
  } catch {
    return false;
  }
}

function cloneItem<T extends { id: string }>(validate: (x: unknown) => x is T, item: T): T {
  if (!isValid(validate, item)) throw new Error("新记录格式无效或缺少非空标识，未写入本地存储");
  let raw: string | undefined;
  try { raw = JSON.stringify(item); } catch { throw new Error("新记录无法序列化为合法数据，未写入本地存储"); }
  if (typeof raw !== "string") throw new Error("新记录无法序列化为合法数据，未写入本地存储");
  const snap: unknown = JSON.parse(raw);
  if (!isValid(validate, snap) || snap.id !== item.id) {
    throw new Error("新记录序列化校验失败或标识无效，未写入本地存储");
  }
  return snap;
}

export function archive<T extends { id: string }>(
  store: Pick<Storage, "getItem" | "setItem">,
  key: string,
  validate: (x: unknown) => x is T
): { list: () => T[]; append: (item: T) => void } {
  const readRaw = (): unknown => {
    try { return store.getItem(key); } catch (err) { throw storageError(err, "读取"); }
  };
  const readAll = (): { rows: T[]; ids: Set<string> } => {
    const raw = readRaw();
    if (raw === null || raw === undefined) return { rows: [], ids: new Set<string>() };
    if (typeof raw !== "string") throw new Error("本地归档数据格式异常，未做覆盖，请先导出备份");
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new Error("本地归档数据解析失败，内容已损坏，未做覆盖，请先导出备份"); }
    if (!isObj(parsed)) throw new Error("本地归档数据结构损坏，未做覆盖，请保留原始数据");
    if (parsed["version"] !== VERSION) throw new Error("本地归档版本不受支持或已损坏，未做覆盖，请保留原始数据");
    const rawRows = parsed["rows"];
    if (!Array.isArray(rawRows)) throw new Error("本地归档记录列表损坏，未做覆盖，请保留原始数据");
    const list: readonly unknown[] = rawRows;
    const rows: T[] = [];
    const ids = new Set<string>();
    for (const entry of list) {
      if (!isValid(validate, entry)) throw new Error("本地归档包含无效记录或空标识，未做覆盖，请检查原始数据");
      if (ids.has(entry.id)) throw new Error("本地归档存在重复记录标识，数据已损坏，未做覆盖");
      ids.add(entry.id);
      rows.push(entry);
    }
    return { rows, ids };
  };
  return {
    list: (): T[] => readAll().rows.reverse(),
    append(item: T): void {
      const next = cloneItem(validate, item);
      const { rows, ids } = readAll();
      if (ids.has(next.id)) throw new Error("记录标识已存在，禁止覆盖或修改历史记录");
      const nextRows = [...rows, next];
      if (nextRows.length > MAX_ROWS) throw new Error("归档记录已达500条上限，无法继续写入，请先导出备份当前数据");
      const payload = JSON.stringify({ version: VERSION, rows: nextRows });
      if (payload.length > MAX_UTF16) throw new Error("归档数据已超400万字符上限，无法继续写入，请先导出备份当前数据");
      try { store.setItem(key, payload); } catch (err) { throw storageError(err, "写入"); }
      if (readRaw() !== payload) throw new Error("写入后校验失败，本地存储未能保存完整归档，请立即导出备份数据");
    },
  };
}
