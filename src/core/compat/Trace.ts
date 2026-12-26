import type { Move } from '../types'
export type TraceInput=Move
export interface Word {
  line: number;
  column: number;
  raw: string;
}

export interface TraceWord {
  column: number;
  raw: string;
}

export interface TraceEvent {
  sequence: number;
  callPath:number[];
  action:string;
  workOffset:string;
  cycle?:Move['millCycle'];
  line: number;
  iteration?: number;
  words: TraceWord[];
  tool: number;
  offset: number;
  beforePosition: Record<string, number> | null;
  afterPosition: Record<string, number>;
  evidence: string;
  file: string;
  runId: string;
}

export function events(
  moves: readonly TraceInput[],
  words: readonly Word[],
  selected: readonly number[],
  file: string,
  evidence: string,
  runId: string,
): TraceEvent[] {
  const validSelected = new Set<number>();
  for (const moveNumber of selected) {
    if (Number.isInteger(moveNumber) && moveNumber >= 1 && moveNumber <= moves.length) {
      validSelected.add(moveNumber);
    }
  }

  if (validSelected.size === 0) {
    return [];
  }

  const orderedSelection = Array.from(validSelected).sort((a, b) => a - b);

  const neededLines = new Set<number>();
  for (const sequence of orderedSelection) {
    const move = moves[sequence - 1];
    if (move !== undefined) {
      neededLines.add(move.line + 1);
    }
  }

  const wordsByLine = new Map<number, TraceWord[]>();
  for (const word of words) {
    if (!neededLines.has(word.line)) {
      continue;
    }
    let lineWords = wordsByLine.get(word.line);
    if (lineWords === undefined) {
      lineWords = [];
      wordsByLine.set(word.line, lineWords);
    }
    lineWords.push({
      column: word.column,
      raw: word.raw,
    });
  }

  const records: TraceEvent[] = [];
  for (const sequence of orderedSelection) {
    const moveIndex = sequence - 1;
    const move = moves[moveIndex];
    if (move === undefined) {
      continue;
    }

    const line = move.line + 1;
    const indexedWords = wordsByLine.get(line);
    const sourceWords: TraceWord[] =
      indexedWords === undefined
        ? []
        : indexedWords.map((word) => ({
            column: word.column,
            raw: word.raw,
          }));

    const previousMove = moveIndex > 0 ? moves[moveIndex - 1] : undefined;
    const beforePosition =
      previousMove !== undefined ? {...previousMove.position} : null;
    const afterPosition = {...move.position};

    const record: TraceEvent = {
      sequence,
      callPath:(move.callPath??[]).map(n=>n+1),action:move.kind,workOffset:move.state.workOffset,cycle:move.millCycle,
      line,
      words: sourceWords,
      tool: move.state.tool,
      offset: move.state.offset,
      beforePosition,
      afterPosition,
      evidence,
      file,
      runId,
    };

    if (move.iteration !== undefined) {
      record.iteration = move.iteration;
    }

    records.push(record);
  }

  return records;
}
