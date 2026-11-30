import { LAYOUT_PATTERNS, getLayout } from './config';
import {
  circleInsideRect,
  circleInsideSemi,
  pointInRect,
  pointInSemi,
  type Circle,
} from './geometry';
import type { Rect } from './geometry';
import type { LayoutConfig, Vec } from './types';

export interface Cell {
  index: number;
  double: boolean;
  isSky: boolean;
  /** 单格或双格整体外框 */
  outer: Rect;
  /** 双格时的左右两个内格；单格只有一个 */
  halves: Rect[];
  /** 中线（仅双格） */
  divider: Rect | null;
}

export interface Board {
  layout: LayoutConfig;
  cells: Cell[];
  width: number;
  height: number;
}

/**
 * 按画法生成格阵。世界坐标 y 向上：
 * 第 0 格在最底下，最后一格是半圆“天”。
 */
export function buildBoard(layoutId: string): Board {
  const layout = getLayout(layoutId);
  const pattern = LAYOUT_PATTERNS[layout.id] ?? LAYOUT_PATTERNS.classic;
  const { cellW, cellH, pitch, totalW } = layout;

  const cells: Cell[] = pattern.map((double, index) => {
    const y = index * pitch;
    const isSky = index === pattern.length - 1;
    const outer: Rect = double
      ? { x: -totalW / 2, y, w: totalW, h: cellH }
      : { x: -cellW / 2, y, w: cellW, h: cellH };

    let halves: Rect[];
    let divider: Rect | null = null;
    if (double) {
      const hw = totalW / 2;
      halves = [
        { x: -totalW / 2, y, w: hw, h: cellH },
        { x: 0, y, w: hw, h: cellH },
      ];
      divider = { x: -0.75, y, w: 1.5, h: cellH };
    } else {
      halves = [outer];
    }
    return { index, double, isSky, outer, halves, divider };
  });

  const height = (pattern.length - 1) * pitch + cellH + totalW / 2;
  return { layout, cells, width: totalW, height };
}

/** 圆是否完整落在格内（天格 = 矩形底座 + 上半圆） */
export function circleInsideCell(c: Circle, cell: Cell): boolean {
  if (cell.isSky) {
    return circleInsideRect(c, cell.outer) || circleInsideSemi(c, cell.outer);
  }
  return circleInsideRect(c, cell.outer);
}

/** 点是否落在格内（天格含矩形底座与半圆） */
export function pointInCell(p: Vec, cell: Cell): boolean {
  if (cell.isSky) {
    return pointInRect(p, cell.outer) || pointInSemi(p, cell.outer);
  }
  return pointInRect(p, cell.outer);
}
