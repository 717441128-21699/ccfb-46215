import { buildBoard, type Board } from './board';
import { resolveThrow, type ThrowInput, type ThrowOutcome } from './physics';
import {
  buildRoute,
  judgePickup,
  pickupStandPosition,
  resolveHop,
  type HopInput,
  type HopOutcome,
} from './hopping';
import { aiHopInput, aiPickupOffset, chooseThrow } from './ai';
import { FAIL_MESSAGES, playerLabel, throwJudgeToReason } from './messages';
import { makeRng, type Rng } from './rng';
import type {
  FailReason,
  FeetMode,
  LogEntry,
  PlayerId,
  Vec,
} from './types';

export type Phase =
  | 'throw'
  | 'hop-up'
  | 'turn'
  | 'hop-down'
  | 'pickup'
  | 'finished';

export interface MatchPlayer {
  id: PlayerId;
  /** 已通过格数：下一次要扔的默认格序号 */
  progress: number;
  fatigue: number;
}

export interface PickupInput {
  stance: FeetMode;
  offsetX: number;
  offsetY: number;
}

export interface MatchSnapshot {
  phase: Phase;
  current: PlayerId;
  players: Record<PlayerId, MatchPlayer>;
  tileCell: number | null;
  tilePos: Vec | null;
  routeUp: number[];
  routeDown: number[];
  pickupCell: number | null;
  routeIndex: number;
  lastThrow: ThrowOutcome | null;
  lastHop: HopOutcome | null;
  lastFail: FailReason | null;
  winner: PlayerId | null;
  turnNumber: number;
  log: LogEntry[];
}

export interface MatchOptions {
  layoutId: string;
  groundId: string;
  seed?: number;
}

type Listener = (snap: MatchSnapshot) => void;

export class Match {
  readonly board: Board;
  readonly groundId: string;
  private readonly rng: Rng;
  private listeners = new Set<Listener>();
  private logId = 0;

  phase: Phase = 'throw';
  current: PlayerId = 'human';
  players: Record<PlayerId, MatchPlayer> = {
    human: { id: 'human', progress: 0, fatigue: 0 },
    ai: { id: 'ai', progress: 0, fatigue: 0 },
  };
  tileCell: number | null = null;
  tilePos: Vec | null = null;
  routeUp: number[] = [];
  routeDown: number[] = [];
  pickupCell: number | null = null;
  routeIndex = 0;
  lastThrow: ThrowOutcome | null = null;
  lastHop: HopOutcome | null = null;
  lastFail: FailReason | null = null;
  winner: PlayerId | null = null;
  turnNumber = 1;
  log: LogEntry[] = [];

  constructor(opts: MatchOptions) {
    this.board = buildBoard(opts.layoutId);
    this.groundId = opts.groundId;
    this.rng = makeRng(opts.seed);
  }

  get cellCount(): number {
    return this.board.cells.length;
  }

  /** 本轮可以瞄准的格子（从当前进度到天格） */
  availableTargets(): number[] {
    const start = this.players[this.current].progress;
    return Array.from({ length: this.cellCount - start }, (_, i) => start + i);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  snapshot(): MatchSnapshot {
    return {
      phase: this.phase,
      current: this.current,
      players: {
        human: { ...this.players.human },
        ai: { ...this.players.ai },
      },
      tileCell: this.tileCell,
      tilePos: this.tilePos ? { ...this.tilePos } : null,
      routeUp: [...this.routeUp],
      routeDown: [...this.routeDown],
      pickupCell: this.pickupCell,
      routeIndex: this.routeIndex,
      lastThrow: this.lastThrow,
      lastHop: this.lastHop,
      lastFail: this.lastFail,
      winner: this.winner,
      turnNumber: this.turnNumber,
      log: [...this.log],
    };
  }

  // ---------- 玩家操作 ----------

  humanThrow(input: ThrowInput): void {
    this.assertPhase('throw', 'human');
    this.doThrow(input);
  }

  humanHop(input: HopInput): void {
    if (this.current !== 'human') throw new Error('还没轮到你');
    if (this.phase !== 'hop-up' && this.phase !== 'hop-down') {
      throw new Error('当前不在跳格阶段');
    }
    this.doHop(input);
  }

  humanTurnAround(): void {
    this.assertPhase('turn', 'human');
    this.beginDownLeg();
  }

  humanPickup(input: PickupInput): void {
    this.assertPhase('pickup', 'human');
    this.doPickup(input);
  }

  // ---------- 电脑自动行动 ----------

  aiStep(): void {
    if (this.current !== 'ai' || this.phase === 'finished') return;
    if (this.phase === 'throw') {
      const me = this.players.ai;
      const input = chooseThrow(
        this.board,
        this.groundId,
        {
          myProgress: me.progress,
          oppProgress: this.players.human.progress,
          moodSeed: this.turnNumber * 100003,
        },
        this.rng,
      );
      this.doThrow(input);
      return;
    }
    if (this.phase === 'turn') {
      this.beginDownLeg();
      return;
    }
    if (this.phase === 'pickup') {
      const off = aiPickupOffset(this.rng);
      this.doPickup({ stance: 'single', offsetX: off.x, offsetY: off.y });
      return;
    }
    const cell = this.activeRouteCell();
    const input = aiHopInput(cell, this.board, this.rng);
    this.doHop(input);
  }

  // ---------- 内部流程 ----------

  private activeRouteCell(): number {
    const route = this.phase === 'hop-up' ? this.routeUp : this.routeDown;
    const cell = route[this.routeIndex];
    if (cell === undefined) throw new Error('路线上已经没有格子了');
    return cell;
  }

  private doThrow(input: ThrowInput): void {
    this.lastFail = null;
    this.lastHop = null;
    // 清掉上一位失手者留在场上的瓦片
    this.tileCell = null;
    const outcome = resolveThrow(this.board, this.groundId, input, this.rng);
    this.lastThrow = outcome;
    this.pushLog(
      `${playerLabel(this.current)}把瓦片扔向第 ${input.target + 1} 格`,
      false,
    );

    if (outcome.judge.kind !== 'ok') {
      const reason = throwJudgeToReason(outcome.judge.kind as 'line' | 'out');
      this.tilePos = outcome.final;
      this.failTurn(reason);
      return;
    }

    this.tileCell = input.target;
    this.tilePos = outcome.final;
    const route = buildRoute(this.cellCount, input.target);
    this.routeUp = route.up;
    this.routeDown = route.down;
    this.pickupCell = route.pickupCell;
    this.routeIndex = 0;
    this.players[this.current].fatigue = 0;
    this.phase = 'hop-up';
    this.pushLog(`瓦片稳稳落进第 ${input.target + 1} 格，开始跳格`, false);
    this.emit();
  }

  private doHop(input: HopInput): void {
    if (this.tileCell === null) throw new Error('场上没有瓦片');
    const player = this.players[this.current];
    const outcome = resolveHop(
      this.board,
      player.fatigue,
      this.tileCell,
      input,
      this.rng,
    );
    this.lastHop = outcome;

    if (outcome.failReason) {
      this.failTurn(outcome.failReason);
      return;
    }
    player.fatigue = outcome.fatigue;
    this.routeIndex += 1;

    if (this.phase === 'hop-up') {
      if (this.routeIndex >= this.routeUp.length) {
        // 瓦片在天格时无法落天，直接原地转身进入回程
        this.phase = this.tileCell === this.cellCount - 1 ? 'hop-down' : 'turn';
        if (this.phase === 'hop-down') this.routeIndex = 0;
      }
    } else if (this.phase === 'hop-down') {
      const landedCell = this.routeDown[this.routeIndex - 1];
      if (landedCell === this.pickupCell) {
        this.phase = 'pickup';
      } else if (this.routeIndex >= this.routeDown.length) {
        // 兜底：没触发捡瓦也结束（正常不会走到）
        this.completeTurn();
      }
    }
    this.emit();
  }

  private beginDownLeg(): void {
    this.phase = 'hop-down';
    this.routeIndex = 0;
    this.emit();
  }

  private doPickup(input: PickupInput): void {
    if (this.pickupCell === null || this.tileCell === null) {
      throw new Error('没有可捡的瓦片');
    }
    const cell = this.board.cells[this.pickupCell];
    const pos = pickupStandPosition(cell, input.offsetX, input.offsetY);
    const result = judgePickup(this.board, this.tileCell, {
      standCell: this.pickupCell,
      stance: input.stance,
      pos,
    });
    if (!result.ok && result.reason) {
      this.failTurn(result.reason);
      return;
    }
    this.pushLog(
      `${playerLabel(this.current)}单脚站稳，弯腰捡起了瓦片`,
      false,
    );
    this.completeTurn();
  }

  private completeTurn(): void {
    const player = this.players[this.current];
    const passed = (this.tileCell ?? 0) + 1;
    player.progress = Math.max(player.progress, passed);
    player.fatigue = 0;
    this.tileCell = null;
    this.tilePos = null;
    this.routeUp = [];
    this.routeDown = [];
    this.pickupCell = null;
    this.routeIndex = 0;

    if (player.progress >= this.cellCount) {
      this.winner = this.current;
      this.phase = 'finished';
      this.pushLog(`${playerLabel(this.current)}跳完所有格子，赢了！`, false);
      this.emit();
      return;
    }
    this.switchPlayer(true);
  }

  private failTurn(reason: FailReason): void {
    this.lastFail = reason;
    const player = this.players[this.current];
    player.fatigue = 0;
    this.pushLog(`${playerLabel(this.current)}${FAIL_MESSAGES[reason]}`, true);
    this.lastHop = null;
    // 失手瓦片留在原地做标记，下一人开扔时清掉
    this.switchPlayer(false);
  }

  private switchPlayer(clearTile: boolean): void {
    this.current = this.current === 'human' ? 'ai' : 'human';
    this.turnNumber += 1;
    this.phase = 'throw';
    this.tileCell = null;
    if (clearTile) this.tilePos = null;
    this.routeUp = [];
    this.routeDown = [];
    this.pickupCell = null;
    this.routeIndex = 0;
    this.players[this.current].fatigue = 0;
    this.emit();
  }

  private pushLog(text: string, fail: boolean): void {
    this.log.push({ id: ++this.logId, player: this.current, text, fail });
    if (this.log.length > 60) this.log.shift();
  }

  private assertPhase(phase: Phase, who: PlayerId): void {
    if (this.current !== who) throw new Error('还没轮到你');
    if (this.phase !== phase) throw new Error(`当前阶段是 ${this.phase}，不是 ${phase}`);
  }

  private emit(): void {
    const snap = this.snapshot();
    this.listeners.forEach((fn) => fn(snap));
  }
}
