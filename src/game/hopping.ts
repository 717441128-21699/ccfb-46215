import { FOOT_RADIUS } from './physics';
import {
  circleIntersectsRect,
  circleIntersectsSemi,
  clamp,
  type Circle,
  type Rect,
} from './geometry';
import { gaussianFactory, type Rng } from './rng';
import type { FailReason, FeetMode, JudgeResult, Vec } from './types';
import { circleInsideCell, type Board, type Cell } from './board';

export interface HopInput {
  /** 打算落的格子 */
  cell: number;
  /** single 单脚 / double 双脚分开 */
  stance: FeetMode;
  /** 格内瞄准偏移 -1..1 */
  offsetX: number;
  offsetY: number;
}

export interface Foot {
  pos: Vec;
  half: number;
}

export interface HopOutcome {
  input: HopInput;
  actual: Vec;
  feet: Foot[];
  judge: JudgeResult;
  failReason: FailReason | null;
  /** 落地后的连续单脚数（疲劳值） */
  fatigue: number;
}

/** 生成上下场路线：跳过瓦片所在格，pickupCell 为回程捡瓦的站立格 */
export function buildRoute(
  cellCount: number,
  tileCell: number,
): { up: number[]; down: number[]; pickupCell: number } {
  const all = Array.from({ length: cellCount }, (_, i) => i);
  const up = all.filter((i) => i !== tileCell);
  const down = [...up].reverse();
  const pickupCell = tileCell + 1 < cellCount ? tileCell + 1 : tileCell - 1;
  return { up, down, pickupCell };
}

/** 单脚连跳越多越不稳：疲劳越高，落点散布越大 */
export function hopSigma(fatigue: number): number {
  return Math.min(11, 2.6 + fatigue * 1.05);
}

function aimPointOf(cell: Cell, ox: number, oy: number): Vec {
  const o = cell.outer;
  return {
    x: o.x + o.w / 2 + clamp(ox, -1, 1) * o.w * 0.28,
    y: o.y + o.h / 2 + clamp(oy, -1, 1) * o.h * 0.3,
  };
}

export function resolveHop(
  board: Board,
  fatigueBefore: number,
  tileCell: number | null,
  input: HopInput,
  rng: Rng,
): HopOutcome {
  const cell = board.cells[input.cell];
  const gauss = gaussianFactory(rng);
  const aimed = aimPointOf(cell, input.offsetX, input.offsetY);
  const sigma = hopSigma(fatigueBefore);
  const actual: Vec = {
    x: aimed.x + gauss() * sigma * 0.8,
    y: aimed.y + gauss() * sigma,
  };

  const feet = placeFeet(cell, input.stance, actual);
  const failReason = judgeFeet(board, cell, input.stance, feet, tileCell);
  const judge: JudgeResult = failReason
    ? { kind: failReason === 'foot-out' ? 'out' : 'line', cellIndex: input.cell }
    : { kind: 'ok', cellIndex: input.cell };

  const fatigue = input.stance === 'single' ? fatigueBefore + 1 : Math.max(0, fatigueBefore - 2);
  return { input, actual, feet, judge, failReason, fatigue };
}

function placeFeet(cell: Cell, stance: FeetMode, actual: Vec): Foot[] {
  if (stance === 'single') return [{ pos: actual, half: 0 }];
  if (cell.double) {
    // 双脚分别落在左右半格中心附近
    return cell.halves.map((h, half) => ({
      pos: { x: h.x + h.w / 2, y: actual.y },
      half,
    }));
  }
  // 单格里却用双脚：两脚挤在落点两侧（必判失手）
  return [
    { pos: { x: actual.x - 7, y: actual.y }, half: 0 },
    { pos: { x: actual.x + 7, y: actual.y }, half: 0 },
  ];
}

function judgeFeet(
  board: Board,
  cell: Cell,
  stance: FeetMode,
  feet: Foot[],
  tileCell: number | null,
): FailReason | null {
  // 1. 落脚点滑进瓦片格 → 不能踩
  if (tileCell !== null) {
    const tc = board.cells[tileCell];
    for (const foot of feet) {
      if (circleInsideCell(footCircle(foot.pos), tc)) return 'land-on-tile';
    }
  }

  // 2. 脚法与格子不匹配（双格单脚时落点本就靠近中线，先判脚法）
  if (cell.double && stance === 'single') return 'one-foot-double';
  if (!cell.double && stance === 'double') return 'two-feet-single';

  // 3. 脚踩本格粉笔线（含双格中线）
  for (const foot of feet) {
    if (touchesCellBorder(foot.pos, cell)) return 'foot-line';
  }

  // 4. 脚出到格阵外
  for (const foot of feet) {
    if (!insideAnyCell(board, foot.pos)) return 'foot-out';
  }
  return null;
}

function footCircle(pos: Vec): Circle {
  return { x: pos.x, y: pos.y, r: FOOT_RADIUS };
}

/** 脚是否碰到指定格子的粉笔线 */
export function touchesCellBorder(pos: Vec, cell: Cell): boolean {
  const c = footCircle(pos);
  const o = cell.outer;
  const borders: Rect[] = [
    { x: o.x, y: o.y, w: o.w, h: 1.6 },
    { x: o.x, y: o.y + o.h - 1.6, w: o.w, h: 1.6 },
    { x: o.x, y: o.y, w: 1.6, h: o.h },
    { x: o.x + o.w - 1.6, y: o.y, w: 1.6, h: o.h },
  ];
  if (cell.isSky && circleIntersectsSemi(c, o)) return true;
  if (borders.some((b) => circleIntersectsRect(c, b))) return true;
  if (cell.divider && circleIntersectsRect(c, cell.divider)) return true;
  return false;
}

function insideAnyCell(board: Board, pos: Vec): boolean {
  const c = footCircle(pos);
  return board.cells.some((cell) => circleInsideCell(c, cell));
}

/** 捡瓦站立位置：单格取格心，双格自动站到左半格中心，避开粉笔中线 */
export function pickupStandPosition(cell: Cell, ox: number, oy: number): Vec {
  if (cell.double) {
    const half = cell.halves[0];
    return {
      x: half.x + half.w / 2 + clamp(ox, -1, 1) * half.w * 0.3,
      y: cell.outer.y + cell.outer.h / 2 + clamp(oy, -1, 1) * cell.outer.h * 0.3,
    };
  }
  return aimPointOf(cell, ox, oy);
}

export interface PickupInput {
  standCell: number;
  stance: FeetMode;
  pos: Vec;
}

export interface PickupOutcome {
  ok: boolean;
  reason: FailReason | null;
}

/** 捡瓦片：必须单脚站在相邻格里，且站脚本身不压线、不出界 */
export function judgePickup(
  board: Board,
  tileCell: number,
  input: PickupInput,
): PickupOutcome {
  if (input.stance !== 'single') return { ok: false, reason: 'pickup-stance' };
  if (Math.abs(input.standCell - tileCell) !== 1) {
    return { ok: false, reason: 'pickup-adjacent' };
  }
  const standCell = board.cells[input.standCell];
  if (touchesCellBorder(input.pos, standCell)) return { ok: false, reason: 'foot-line' };
  if (!insideAnyCell(board, input.pos)) return { ok: false, reason: 'foot-out' };
  return { ok: true, reason: null };
}
