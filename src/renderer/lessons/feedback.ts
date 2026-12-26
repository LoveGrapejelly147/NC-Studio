export type Observation = {
  part: 'L01' | 'M01';
  aligned: boolean;
  finished: boolean;
  blocked: boolean;
  wrongTool: boolean;
  programIssue: boolean;
  offsetIssue: boolean | null;
  traceable: boolean;
  verdict: '合格' | '超差' | '待复核';
  reflectionCorrect: boolean;
};

export function feedback(o: Observation): {
  id: string;
  group: 'operation' | 'process' | 'dimension' | 'review';
  cost: number;
  label: string;
  fix: string;
  critical?: boolean;
}[] {
  const events: {
    id: string;
    group: 'operation' | 'process' | 'dimension' | 'review';
    cost: number;
    label: string;
    fix: string;
    critical?: boolean;
  }[] = [];

  if (!o.aligned) {
    events.push({
      id: 'align',
      group: 'operation',
      cost: 10,
      label: '对刀设置缺失',
      fix: '自动运行前，在实训栏完成对刀并核对零点。',
    });
  }

  if (!o.finished) {
    events.push({
      id: 'incomplete',
      group: 'operation',
      cost: 15,
      label: '加工未完成',
      fix: '补全剩余加工并复检尺寸',
    });
  }

  if (o.blocked) {
    events.push({
      id: 'interlock',
      group: 'operation',
      cost: 25,
      label: '违规启动触发联锁',
      fix: '在仿真中检查防护门与夹紧状态，复位并重新回参考点。',
      critical: true,
    });
  }

  if (o.wrongTool) {
    events.push({
      id: 'tooling',
      group: 'process',
      cost: 10,
      label: '刀具选择错误',
      fix: '按工序卡更换正确刀具',
    });
  }

  if (o.programIssue) {
    if (o.part === 'L01') {
      events.push({
        id: 'program',
        group: 'process',
        cost: 15,
        label: '直径编程错误',
        fix: '核对 N10 的 X 直径值，再对照 G70 精车轨迹。',
      });
    } else {
      events.push({
        id: 'program',
        group: 'process',
        cost: 15,
        label: '槽底 Z 指令偏差',
        fix: '对照题图核对两次下刀的 Z 终点，区分槽深与槽宽。',
      });
    }
  }

  if (o.offsetIssue === true) {
    if (o.part === 'L01') {
      events.push({
        id: 'offset',
        group: 'process',
        cost: 10,
        label: '等效直径偏置异常',
        fix: '在对照副本中还原等效直径偏置，勿将其直接填入磨损表。',
      });
    } else {
      events.push({
        id: 'offset',
        group: 'process',
        cost: 10,
        label: 'G54 Z 偏移异常',
        fix: '仅在副本将 G54 Z 恢复到原始基准 −320 mm，重算槽深。',
      });
    }
  }

  if (!o.traceable) {
    events.push({
      id: 'evidence',
      group: 'process',
      cost: 0,
      label: '追溯证据缺失',
      fix: '补齐记录并转人工复核',
    });
  }

  if (o.verdict === '超差') {
    events.push({
      id: 'size',
      group: 'dimension',
      cost: 35,
      label: '尺寸超差',
      fix: o.part === 'L01' ? '以右端面为基准复测直径，分别核对程序和等效偏置。' : '复测槽深，固定板料并核对 G54 Z 的变化。',
    });
  } else if (o.verdict === '待复核') {
    events.push({
      id: 'uncertain',
      group: 'dimension',
      cost: 0,
      label: '尺寸待复核',
      fix: '复测尺寸并人工确认',
    });
  }

  if (!o.reflectionCorrect) {
    events.push({
      id: 'reasoning',
      group: 'review',
      cost: 15,
      label: '反思结论错误',
      fix: '对照证据改写反思结论',
    });
  }

  return events;
}
