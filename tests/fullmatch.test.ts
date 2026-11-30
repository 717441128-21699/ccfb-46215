import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/match';
import { calibratedPower } from '../src/game/ai';

function autoPlay(match: Match, maxSteps: number): number {
  let steps = 0;
  while (match.phase !== 'finished' && steps < maxSteps) {
    steps++;
    if (match.current === 'ai') {
      match.aiStep();
      continue;
    }
    if (match.phase === 'throw') {
      const target = match.players.human.progress;
      // 玩家也带随机失误：力度/方向加噪，模拟真人
      const noise = (Math.sin(steps * 12.9898) * 43758.5453) % 1;
      const power = Math.max(0.05, Math.min(1, calibratedPower(match.board, target) + (noise - 0.5) * 0.12));
      const direction = (Math.sin(steps * 7.13) * 0.35);
      match.humanThrow({ target, power, direction });
    } else if (match.phase === 'turn') {
      match.humanTurnAround();
    } else if (match.phase === 'pickup') {
      match.humanPickup({ stance: 'single', offsetX: 0, offsetY: 0 });
    } else {
      const route = match.phase === 'hop-up' ? match.routeUp : match.routeDown;
      const cell = route[match.routeIndex];
      const stance = match.board.cells[cell].double ? 'double' : 'single';
      const wobble = (Math.sin(steps * 3.7) * 0.3);
      match.humanHop({ cell, stance, offsetX: wobble, offsetY: wobble * 0.6 });
    }
  }
  return steps;
}

describe('全自动对局压力测试', () => {
  it('20 个随机种子下都能正常分出胜负', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const match = new Match({ layoutId: 'classic', groundId: 'cement', seed });
      const steps = autoPlay(match, 6000);
      expect(match.phase, `seed ${seed} 未终局`).toBe('finished');
      expect(match.winner === 'human' || match.winner === 'ai').toBe(true);
      expect(steps).toBeLessThan(6000);
      const winner = match.players[match.winner as 'human' | 'ai'];
      expect(winner.progress).toBe(match.cellCount);
    }
  });

  it('三种画法 × 三种地面组合都能完整对局', () => {
    const layouts = ['classic', 'long', 'wide'];
    const grounds = ['cement', 'asphalt', 'tile'];
    for (const layoutId of layouts) {
      for (const groundId of grounds) {
        const match = new Match({ layoutId, groundId, seed: 11 });
        const steps = autoPlay(match, 8000);
        expect(match.phase, `${layoutId}/${groundId}`).toBe('finished');
        expect(steps).toBeLessThan(8000);
      }
    }
  });

  it('进度只会单调增加且不超过总格数', () => {
    const match = new Match({ layoutId: 'long', groundId: 'tile', seed: 5 });
    let prevHuman = 0;
    let prevAi = 0;
    let guard = 0;
    while (match.phase !== 'finished' && guard < 8000) {
      guard++;
      match.aiStep();
      if (match.current === 'human') {
        if (match.phase === 'throw') {
          match.humanThrow({
            target: match.players.human.progress,
            power: calibratedPower(match.board, match.players.human.progress),
            direction: 0,
          });
        } else if (match.phase === 'turn') {
          match.humanTurnAround();
        } else if (match.phase === 'pickup') {
          match.humanPickup({ stance: 'single', offsetX: 0, offsetY: 0 });
        } else {
          const route = match.phase === 'hop-up' ? match.routeUp : match.routeDown;
          const cell = route[match.routeIndex];
          match.humanHop({
            cell,
            stance: match.board.cells[cell].double ? 'double' : 'single',
            offsetX: 0,
            offsetY: 0,
          });
        }
      }
      expect(match.players.human.progress).toBeGreaterThanOrEqual(prevHuman);
      expect(match.players.ai.progress).toBeGreaterThanOrEqual(prevAi);
      expect(match.players.human.progress).toBeLessThanOrEqual(match.cellCount);
      expect(match.players.ai.progress).toBeLessThanOrEqual(match.cellCount);
      prevHuman = match.players.human.progress;
      prevAi = match.players.ai.progress;
    }
    expect(match.phase).toBe('finished');
  });
});
