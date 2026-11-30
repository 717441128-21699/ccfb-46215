import { aimPoint, resolveThrow, type ThrowInput } from './physics';
import { gaussianFactory, makeRng, mulberry32, type Rng } from './rng';
import { clamp } from './geometry';
import type { Board } from './board';
import type { FeetMode, Vec } from './types';

export interface AiContext {
  myProgress: number;
  oppProgress: number;
  /** 每次决策换一个种子，避免套路固化 */
  moodSeed: number;
}

const MC_SAMPLES = 48;

/** 反推：要落到目标格瞄准点，需要多大力度 */
export function calibratedPower(board: Board, target: number): number {
  const aimY = aimPoint(board, target).y;
  const maxY = board.height;
  return clamp((aimY - 40) / (maxY - 30), 0.05, 1);
}

/** 蒙特卡洛估计某个目标格的扔瓦成功率（含滑行与压线） */
export function estimateSuccess(
  board: Board,
  groundId: string,
  target: number,
  seed: number,
): number {
  const localRng = mulberry32(seed);
  const gauss = gaussianFactory(localRng);
  const basePower = calibratedPower(board, target);
  let wins = 0;
  for (let i = 0; i < MC_SAMPLES; i++) {
    const input: ThrowInput = {
      target,
      power: clamp(basePower + gauss() * 0.035, 0.02, 1),
      direction: clamp(gauss() * 0.15, -0.6, 0.6),
    };
    const outcome = resolveThrow(board, groundId, input, localRng);
    if (outcome.judge.kind === 'ok') wins++;
  }
  return wins / MC_SAMPLES;
}

/**
 * 电脑选目标：
 * - 领先（gap 小/负）求稳，只扔眼前一格；
 * - 落后越多冒险倾向越强，愿意冲远处格子一把多赚。
 */
export function chooseThrow(
  board: Board,
  groundId: string,
  ctx: AiContext,
  rng: Rng,
): ThrowInput {
  const last = board.cells.length - 1;
  const gap = ctx.oppProgress - ctx.myProgress;
  // 领先时间距为负 → 胃口小、风险惩罚大；落后越多 → 胃口越大、惩罚消失
  const appetite = clamp(0.3 + gap * 0.22, 0.08, 0.95);
  const riskPenalty = clamp(-gap * 0.07, 0, 0.55);

  let best = ctx.myProgress;
  let bestUtility = -Infinity;
  for (let k = ctx.myProgress; k <= last; k++) {
    const reward = k - ctx.myProgress + 1;
    const p = estimateSuccess(board, groundId, k, ctx.moodSeed + k * 7919);
    const reach = reward - 1;
    // 保守基线只看成功率；冒险加成随落后程度放大；
    // 领先时风险惩罚压过加成，电脑会老老实实扔眼前一格
    const safeBase = p;
    const riskBonus = appetite * reach * (0.3 + p);
    const penalty = riskPenalty * reach;
    const utility = safeBase + riskBonus - penalty + rng() * 0.03;
    if (utility > bestUtility) {
      bestUtility = utility;
      best = k;
    }
  }

  const gauss = gaussianFactory(rng);
  return {
    target: best,
    power: clamp(calibratedPower(board, best) + gauss() * 0.03, 0.02, 1),
    direction: clamp(gauss() * 0.15, -0.6, 0.6),
  };
}

/** 电脑自动跳格：脚法跟着格子类型走，瞄准格心带小偏差 */
export function aiHopInput(cellIndex: number, board: Board, rng: Rng): {
  cell: number;
  stance: FeetMode;
  offsetX: number;
  offsetY: number;
} {
  const gauss = gaussianFactory(rng);
  const cell = board.cells[cellIndex];
  return {
    cell: cellIndex,
    stance: cell.double ? 'double' : 'single',
    offsetX: clamp(gauss() * 0.2, -0.6, 0.6),
    offsetY: clamp(gauss() * 0.2, -0.6, 0.6),
  };
}

export function aiPickupOffset(rng: Rng): Pick<Vec, 'x' | 'y'> {
  const gauss = gaussianFactory(rng);
  return { x: clamp(gauss() * 0.25, -0.7, 0.7), y: clamp(gauss() * 0.25, -0.7, 0.7) };
}

export function makeDecisionRng(seed: number): Rng {
  return makeRng(seed);
}
