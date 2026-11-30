import { describe, expect, it } from 'vitest';
import { buildBoard } from '../src/game/board';
import { judgeTile, resolveThrow, TILE_RADIUS } from '../src/game/physics';
import {
  buildRoute,
  hopSigma,
  judgePickup,
  resolveHop,
} from '../src/game/hopping';
import { calibratedPower, chooseThrow, estimateSuccess } from '../src/game/ai';
import { Match } from '../src/game/match';
import { mulberry32 } from '../src/game/rng';

describe('瓦片判定', () => {
  const board = buildBoard('classic');
  const cell0 = board.cells[0];

  it('瓦片在格心判通过', () => {
    const r = judgeTile(board, cell0, { x: 0, y: cell0.outer.y + 40 });
    expect(r.kind).toBe('ok');
  });

  it('瓦片碰到粉笔线判压线失手', () => {
    const nearLine = { x: 0, y: cell0.outer.y + TILE_RADIUS * 0.5 };
    const r = judgeTile(board, cell0, nearLine);
    expect(r.kind).toBe('line');
  });

  it('瓦片扔出格阵判出界失手', () => {
    const r = judgeTile(board, cell0, { x: 500, y: 999 });
    expect(r.kind).toBe('out');
  });

  it('同样力度下越远落点散布越大', () => {
    const near = collectThrows(board, 0);
    const far = collectThrows(board, board.cells.length - 1);
    const spread = (pts: number[]) => {
      const mean = pts.reduce((a, b) => a + b, 0) / pts.length;
      return Math.sqrt(pts.map((y) => (y - mean) ** 2).reduce((a, b) => a + b, 0) / pts.length);
    };
    expect(spread(far)).toBeGreaterThan(spread(near) * 1.5);
  });

  it('光滑地砖比水泥地滑得远', () => {
    const cement = avgSlide(board, 'cement');
    const tile = avgSlide(board, 'tile');
    expect(tile).toBeGreaterThan(cement * 1.8);
  });
});

function collectThrows(board: ReturnType<typeof buildBoard>, target: number): number[] {
  const rng = mulberry32(42);
  const power = calibratedPower(board, target);
  const pts: number[] = [];
  for (let i = 0; i < 200; i++) {
    pts.push(resolveThrow(board, 'cement', { target, power, direction: 0 }, rng).landing.y);
  }
  return pts;
}

function avgSlide(board: ReturnType<typeof buildBoard>, ground: string): number {
  const rng = mulberry32(7);
  let sum = 0;
  for (let i = 0; i < 100; i++) {
    sum += resolveThrow(
      board,
      ground,
      { target: 4, power: calibratedPower(board, 4), direction: 0 },
      rng,
    ).slide;
  }
  return sum / 100;
}

describe('跳格判定', () => {
  const board = buildBoard('classic');

  it('单格双脚判失手，双格单脚判失手', () => {
    const rng = mulberry32(1);
    const singleCell = board.cells.find((c) => !c.double && !c.isSky)!;
    const doubleCell = board.cells.find((c) => c.double && !c.isSky)!;

    const twoFeet = resolveHop(board, 0, null, {
      cell: singleCell.index,
      stance: 'double',
      offsetX: 0,
      offsetY: 0,
    }, rng);
    expect(twoFeet.failReason).toBe('two-feet-single');

    const oneFoot = resolveHop(board, 0, null, {
      cell: doubleCell.index,
      stance: 'single',
      offsetX: 0,
      offsetY: 0,
    }, rng);
    expect(oneFoot.failReason).toBe('one-foot-double');
  });

  it('连续单脚越多散布越大', () => {
    expect(hopSigma(6)).toBeGreaterThan(hopSigma(1));
  });

  it('路线跳过瓦片所在格', () => {
    const route = buildRoute(8, 3);
    expect(route.up).not.toContain(3);
    expect(route.down).not.toContain(3);
    expect(route.pickupCell).toBe(4);
  });

  it('捡瓦片必须单脚站在相邻格', () => {
    const badStance = judgePickup(board, 3, { standCell: 4, stance: 'double', pos: { x: 0, y: 0 } });
    expect(badStance.ok).toBe(false);
    const badCell = judgePickup(board, 3, { standCell: 6, stance: 'single', pos: { x: 0, y: 0 } });
    expect(badCell.reason).toBe('pickup-adjacent');
  });
});

describe('电脑对手', () => {
  const board = buildBoard('classic');

  it('成功率估计在 0..1 之间', () => {
    const p = estimateSuccess(board, 'cement', 2, 123);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThanOrEqual(1);
  });

  it('落后时比领先时更愿意冲远处', () => {
    const board2 = buildBoard('classic');
    let leadSum = 0;
    let trailSum = 0;
    for (let seed = 1; seed <= 12; seed++) {
      // 大幅领先求稳 vs 大幅落后冒险
      leadSum += chooseThrow(board2, 'cement', {
        myProgress: 5, oppProgress: 1, moodSeed: seed * 13,
      }, mulberry32(seed)).target;
      trailSum += chooseThrow(board2, 'cement', {
        myProgress: 1, oppProgress: 6, moodSeed: seed * 13,
      }, mulberry32(seed)).target;
    }
    // 落后方平均瞄准格更远（落后更愿意冒险冲远处格子）
    expect(trailSum / 12).toBeGreaterThan(leadSum / 12);
  });
});

describe('完整对局状态机', () => {
  it('一次干净的成功回合后进度推进并换人', () => {
    // 逐种子寻找一个“首扔成功 + 整条路线干净”的对局
    let ok = false;
    for (let seed = 1; seed < 200 && !ok; seed++) {
      const m = new Match({ layoutId: 'classic', groundId: 'cement', seed });
      const board = m.board;
      const target = 0;
      m.humanThrow({ target, power: calibratedPower(board, target), direction: 0 });
      if (m.phase === 'hop-up') {
        runCleanTurn(m);
        if (m.players.human.progress === 1 && m.current === 'ai') ok = true;
      }
    }
    expect(ok).toBe(true);
  });

  it('失手后换人且下次从失手格接着来', () => {
    // 逐种子找一个“离谱扔法必然出界”的对局
    let found = false;
    for (let seed = 1; seed < 300 && !found; seed++) {
      const match = new Match({ layoutId: 'classic', groundId: 'cement', seed });
      match.humanThrow({ target: 0, power: 1, direction: 1 });
      if (match.current === 'ai' && match.players.human.progress === 0) {
        expect(match.availableTargets()[0]).toBe(0);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('失手瓦片留在场上，下一位出手时才清掉', () => {
    let verified = false;
    for (let seed = 1; seed < 300 && !verified; seed++) {
      const match = new Match({ layoutId: 'classic', groundId: 'cement', seed });
      match.humanThrow({ target: 0, power: 1, direction: 1 });
      if (match.current !== 'ai') continue;
      // 失手后瓦片仍在现场（位置保留），但已无瓦片格归属
      expect(match.snapshot().tilePos).not.toBeNull();
      expect(match.snapshot().tileCell).toBeNull();
      // 电脑出手后，旧瓦片被新动作覆盖或清掉
      match.aiStep();
      const snap = match.snapshot();
      if (snap.phase === 'throw') {
        // 电脑也失手：tilePos 是它自己新瓦片的位置（非 null 也合理）
      } else {
        expect(snap.tileCell).not.toBeNull();
      }
      verified = true;
    }
    expect(verified).toBe(true);
  });

  it('电脑可以连续自动行动直到把回合交回玩家', () => {
    const match = new Match({ layoutId: 'classic', groundId: 'cement', seed: 3 });
    let guard = 0;
    while (match.current === 'ai' && match.phase !== 'finished' && guard < 500) {
      match.aiStep();
      guard++;
    }
    expect(guard).toBeLessThan(500);
  });

  it('先跳完所有格子的人获胜', () => {
    const match = new Match({ layoutId: 'classic', groundId: 'cement', seed: 7 });
    let guard = 0;
    while (match.phase !== 'finished' && guard < 4000) {
      if (match.current === 'ai') {
        match.aiStep();
      } else {
        playHumanGreedy(match);
      }
      guard++;
    }
    expect(match.phase).toBe('finished');
    expect(match.winner === 'human' || match.winner === 'ai').toBe(true);
  });
});

function runCleanTurn(match: Match): void {
  const guard = { n: 0 };
  while (match.current === 'human' && match.phase !== 'throw' && guard.n < 60) {
    guard.n++;
    if (match.phase === 'turn') {
      match.humanTurnAround();
    } else if (match.phase === 'pickup') {
      match.humanPickup({ stance: 'single', offsetX: 0, offsetY: 0 });
    } else {
      const cell = match.phase === 'hop-up'
        ? match.routeUp[match.routeIndex]
        : match.routeDown[match.routeIndex];
      const stance = match.board.cells[cell].double ? 'double' : 'single';
      match.humanHop({ cell, stance, offsetX: 0, offsetY: 0 });
    }
  }
}

function playHumanGreedy(match: Match): void {
  if (match.phase === 'throw') {
    const target = match.players.human.progress;
    match.humanThrow({
      target,
      power: calibratedPower(match.board, target),
      direction: 0,
    });
  } else if (match.phase === 'turn') {
    match.humanTurnAround();
  } else if (match.phase === 'pickup') {
    match.humanPickup({ stance: 'single', offsetX: 0, offsetY: 0 });
  } else {
    const cell = match.phase === 'hop-up'
      ? match.routeUp[match.routeIndex]
      : match.routeDown[match.routeIndex];
    const stance = match.board.cells[cell].double ? 'double' : 'single';
    match.humanHop({ cell, stance, offsetX: 0, offsetY: 0 });
  }
}
