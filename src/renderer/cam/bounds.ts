import type { Entity } from './dxf';

const CARDINALS: readonly { readonly angle: number; readonly dx: number; readonly dy: number }[] = [
  { angle: 0, dx: 1, dy: 0 },
  { angle: 90, dx: 0, dy: 1 },
  { angle: 180, dx: -1, dy: 0 },
  { angle: 270, dx: 0, dy: -1 },
];

function normalizeAngle(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

function pointOnCircle(cx: number, cy: number, radius: number, angle: number): { x: number; y: number } {
  const normalized = normalizeAngle(angle);
  switch (normalized) {
    case 0:
      return { x: cx + radius, y: cy };
    case 90:
      return { x: cx, y: cy + radius };
    case 180:
      return { x: cx - radius, y: cy };
    case 270:
      return { x: cx, y: cy - radius };
    default: {
      const radians = (normalized * Math.PI) / 180;
      return { x: cx + radius * Math.cos(radians), y: cy + radius * Math.sin(radians) };
    }
  }
}

function arcSweep(start: number, end: number): number {
  const sweep = normalizeAngle(end) - normalizeAngle(start);
  return sweep > 0 ? sweep : sweep + 360;
}

function arcContains(start: number, sweep: number, angle: number): boolean {
  return normalizeAngle(angle - normalizeAngle(start)) <= sweep;
}

export function bounds(entities: readonly Entity[]): { minX: number; maxX: number; minY: number; maxY: number } {
  if (entities.length === 0) {
    throw new Error('实体列表不能为空');
  }

  const result = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  const addPoint = (x: number, y: number): void => {
    result.minX = Math.min(result.minX, x);
    result.maxX = Math.max(result.maxX, x);
    result.minY = Math.min(result.minY, y);
    result.maxY = Math.max(result.maxY, y);
  };

  for (const entity of entities) {
    if (entity.kind === 'line') {
      addPoint(entity.x1, entity.y1);
      addPoint(entity.x2, entity.y2);
    } else if (entity.kind === 'circle') {
      addPoint(entity.x - entity.r, entity.y - entity.r);
      addPoint(entity.x + entity.r, entity.y + entity.r);
    } else {
      const startPoint = pointOnCircle(entity.x, entity.y, entity.r, entity.start);
      const endPoint = pointOnCircle(entity.x, entity.y, entity.r, entity.end);
      addPoint(startPoint.x, startPoint.y);
      addPoint(endPoint.x, endPoint.y);
      const sweep = arcSweep(entity.start, entity.end);
      for (const cardinal of CARDINALS) {
        if (arcContains(entity.start, sweep, cardinal.angle)) {
          addPoint(entity.x + cardinal.dx * entity.r, entity.y + cardinal.dy * entity.r);
        }
      }
    }
  }

  return result;
}
