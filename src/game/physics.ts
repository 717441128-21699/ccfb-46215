import { getGround } from './config';
import {
  circleIntersectsRect,
  circleIntersectsSemi,
  type Circle,
  type Rect,
} from './geometry';
import { gaussianFactory, type Rng } from './rng';
import type { GroundConfig, JudgeResult, Vec } from './types';
import { circleInsideCell, pointInCell, type Board, type Cell } from './board';

export const TILE_RADIUS = 7;
export const FOOT_RADIUS = 6;

export interface ThrowInput {
  /** 目标格序号 */
  target: number;
  /** 方向偏移：-1（左）到 1（右） */
  direction: number;
  /** 力度：0..1，决定名义飞行距离 */
  power: number;
}

export interface ThrowOutcome {
  input: ThrowInput;
  /** 刚落地（还没滑）的位置 */
  landing: Vec;
  /** 滑完后的最终瓦片位置 */
  final: Vec;
  slide: number;
  judge: JudgeResult;
}

/** 目标格的瞄准点（格心偏下，留出错位余量） */
export function aimPoint(board: Board, index: number): Vec {
  const cell = board.cells[index];
  return { x: 0, y: cell.outer.y + cell.outer.h * 0.42 };
}

/** 力度 0..1 映射到名义飞行距离（世界单位） */
export function powerToDistance(power: number, board: Board): number {
  const maxY = board.height;
  return 40 + Math.max(0, Math.min(1, power)) * (maxY - 30);
}

/**
 * 扔瓦片：同样力度下，目标越远，落点高斯散布越大。
 * 扁平瓦片落地后沿惯性向前滑，地面越光滑滑得越远。
 */
export function resolveThrow(
  board: Board,
  groundId: string,
  input: ThrowInput,
  rng: Rng,
): ThrowOutcome {
  const ground = getGround(groundId);
  const gauss = gaussianFactory(rng);
  const targetCell = board.cells[input.target];

  // 力度决定的名义距离 + 偏差；距离越远 sigma 越大（越远越扔不准）
  const nominal = powerToDistance(input.power, board);
  const distRatio = nominal / board.height;
  const sigmaY = 5 + (distRatio * board.height) ** 1.28 * 0.045;
  const sigmaX = 4 + (distRatio * board.height) ** 1.2 * 0.028;
  const dirBias = input.direction * 22;

  const landing: Vec = {
    x: dirBias + gauss() * sigmaX,
    y: nominal + gauss() * sigmaY,
  };

  // 滑行：与落地纵向速度（用名义距离近似）正相关，摩擦越小越远
  const slide = computeSlide(nominal, ground, rng);
  const final: Vec = { x: landing.x, y: landing.y + slide };

  const judge = judgeTile(board, targetCell, final);
  return { input, landing, final, slide, judge };
}

function computeSlide(nominal: number, ground: GroundConfig, rng: Rng): number {
  const base = nominal * ground.slideCoef * 0.16 * (1.15 - ground.friction);
  const jitter = 0.85 + rng() * 0.3;
  return base * jitter;
}

/** 瓦片压线/出界/入格判定 */
export function judgeTile(board: Board, targetCell: Cell, pos: Vec): JudgeResult {
  const tile: Circle = { x: pos.x, y: pos.y, r: TILE_RADIUS };

  // 1. 完全在目标格内才算干净（天格含矩形底座）
  if (circleInsideCell(tile, targetCell)) return ok(targetCell.index);

  // 2. 碰到任意粉笔线（外框 / 双格中线）→ 压线
  for (const cell of board.cells) {
    if (touchesBorder(tile, cell)) {
      return { kind: 'line', cellIndex: cellAt(board, pos) };
    }
  }

  // 3. 落在别的格子里也算失败（扔错格），按出界处理
  const occupant = cellAt(board, pos);
  if (occupant !== null) return { kind: 'out', cellIndex: occupant };

  // 4. 哪都不在 → 扔出格子外
  return { kind: 'out', cellIndex: null };
}

function touchesBorder(tile: Circle, cell: Cell): boolean {
  const o = cell.outer;
  const borders: Rect[] = [
    { x: o.x, y: o.y, w: o.w, h: 1.6 }, // 下
    { x: o.x, y: o.y + o.h - 1.6, w: o.w, h: 1.6 }, // 上
    { x: o.x, y: o.y, w: 1.6, h: o.h }, // 左
    { x: o.x + o.w - 1.6, y: o.y, w: 1.6, h: o.h }, // 右
  ];
  if (cell.isSky && circleIntersectsSemi(tile, o)) return true;
  if (borders.some((b) => circleIntersectsRect(tile, b))) return true;
  if (cell.divider && circleIntersectsRect(tile, cell.divider)) return true;
  return false;
}

function cellAt(board: Board, pos: Vec): number | null {
  for (const cell of board.cells) {
    if (pointInCell(pos, cell)) return cell.index;
  }
  return null;
}

function ok(index: number): JudgeResult {
  return { kind: 'ok', cellIndex: index };
}
