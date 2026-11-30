import { Container, Graphics, Ticker } from 'pixi.js';
import { getGround } from '../game/config';
import type { Board, Cell } from '../game/board';
import { TILE_RADIUS } from '../game/physics';
import { hopSigma } from '../game/hopping';
import type { MatchSnapshot } from '../game/match';
import type { FeetMode, PlayerId, Vec } from '../game/types';

interface Person {
  root: Container;
}

interface TileAnim {
  from: Vec;
  to: Vec;
  start: number;
  duration: number;
}

interface HopAnim {
  person: PlayerId;
  from: Vec;
  to: Vec;
  start: number;
  duration: number;
}

export interface StageCallbacks {
  onCellClick?: (cell: number) => void;
}

const PLAYER_COLORS: Record<PlayerId, number> = {
  human: 0xd9542b,
  ai: 0x2f6f8f,
};

/** 世界坐标（y 向上）转屏幕坐标（y 向下） */
export class GameStage {
  readonly root = new Container();
  private board: Board;
  private groundId: string;
  private cellLayer = new Container();
  private markerLayer = new Container();
  private tileGfx = new Graphics();
  private people: Record<PlayerId, Person>;
  private aimGfx = new Graphics();
  private clickZones: { cell: Cell; gfx: Graphics }[] = [];
  private tileAnim: TileAnim | null = null;
  private hopAnim: HopAnim | null = null;
  private tilePos: Vec | null = null;
  private lastHopKey = '';
  private lastPersonPos: Record<PlayerId, Vec> = {
    human: { x: 0, y: -10 },
    ai: { x: 0, y: -10 },
  };
  private scale = 1;
  private offsetY = 0;
  private callbacks: StageCallbacks;
  private ticker = new Ticker();

  constructor(
    board: Board,
    groundId: string,
    viewWidth: number,
    viewHeight: number,
    callbacks: StageCallbacks = {},
  ) {
    this.board = board;
    this.groundId = groundId;
    this.callbacks = callbacks;
    this.root.addChild(this.cellLayer, this.markerLayer, this.aimGfx, this.tileGfx);

    this.people = {
      human: this.makePerson(PLAYER_COLORS.human),
      ai: this.makePerson(PLAYER_COLORS.ai),
    };
    Object.values(this.people).forEach((p) => this.root.addChild(p.root));

    this.resize(viewWidth, viewHeight);
    this.drawGround();
    this.drawCells();
    (Object.keys(this.people) as PlayerId[]).forEach((id) => {
      // 等候者先站在格阵左下角外侧
      this.people[id].root.position.set(-(this.board.width / 2 + 26), -4);
    });
    this.ticker.add(this.tick);
    this.ticker.start();
  }

  destroy(): void {
    this.ticker.stop();
    this.ticker.destroy();
    this.root.destroy({ children: true });
  }

  resize(viewWidth: number, viewHeight: number): void {
    const margin = 26;
    const sx = (viewWidth - margin * 2) / (this.board.width + 40);
    const sy = (viewHeight - margin * 2) / this.board.height;
    this.scale = Math.min(sx, sy, 1.35);
    this.root.scale.set(this.scale);
    const worldW = this.board.width * this.scale;
    const worldH = this.board.height * this.scale;
    this.root.x = (viewWidth - worldW) / 2;
    this.offsetY = (viewHeight - worldH) / 2;
    this.root.y = this.offsetY + worldH;
  }

  // ---------- 坐标换算 ----------

  toScreen(p: Vec): Vec {
    return { x: p.x * this.scale, y: -p.y * this.scale };
  }

  // ---------- 场景绘制 ----------

  private drawGround(): void {
    const ground = getGround(this.groundId);
    const g = new Graphics();
    const w = this.board.width + 60;
    const h = this.board.height + 30;
    g.rect(-w / 2, -h, w, h).fill(ground.colors.base);

    // 颗粒/地砖纹理
    for (let i = 0; i < 260; i++) {
      const px = (pseudo(i, 1) - 0.5) * w;
      const py = -pseudo(i, 2) * h;
      const r = 0.8 + pseudo(i, 3) * 1.6;
      g.circle(px, py, r).fill({ color: ground.colors.accent, alpha: 0.35 });
    }
    if (this.groundId === 'tile') {
      // 光滑地砖的砖缝
      const tile = 46;
      for (let x = -w / 2; x <= w / 2; x += tile) {
        g.moveTo(x, -h).lineTo(x, 0).stroke({ color: ground.colors.accent, width: 1, alpha: 0.5 });
      }
      for (let y = -h; y <= 0; y += tile) {
        g.moveTo(-w / 2, y).lineTo(w / 2, y).stroke({ color: ground.colors.accent, width: 1, alpha: 0.5 });
      }
    }
    this.cellLayer.addChild(g);
  }

  private drawCells(): void {
    const ground = getGround(this.groundId);
    const chalk = ground.colors.line;
    this.board.cells.forEach((cell) => {
      const g = new Graphics();
      const o = cell.outer;
      g.rect(o.x, -o.y - o.h, o.w, o.h);
      g.stroke({ color: chalk, width: 2.4, alpha: 0.95, cap: 'round', join: 'round' });

      if (cell.divider) {
        const d = cell.divider;
        g.moveTo(d.x, -d.y).lineTo(d.x, -d.y - d.h)
          .stroke({ color: chalk, width: 2, alpha: 0.9 });
      }
      if (cell.isSky) {
        const cx = o.x + o.w / 2;
        const cy = -o.y - o.h;
        const r = o.w / 2;
        g.arc(cx, cy, r, Math.PI, 0)
          .stroke({ color: chalk, width: 2.4, alpha: 0.95, cap: 'round' });
        g.moveTo(cx - r * 0.45, cy - r * 0.45)
          .lineTo(cx, cy - r * 0.85)
          .lineTo(cx + r * 0.45, cy - r * 0.45)
          .stroke({ color: chalk, width: 2, alpha: 0.8, cap: 'round' });
      }
      this.cellLayer.addChild(g);

      // 编号（粉笔点阵）
      const label = this.cellLayerText(cell);
      this.cellLayer.addChild(label);

      // 点击热区（透明）
      const zone = new Graphics();
      zone.rect(o.x - 2, -o.y - o.h - 2, o.w + 4, o.h + 4).fill({ color: 0xffffff, alpha: 0.001 });
      zone.eventMode = 'static';
      zone.cursor = 'pointer';
      zone.on('pointertap', () => this.callbacks.onCellClick?.(cell.index));
      this.cellLayer.addChild(zone);
      this.clickZones.push({ cell, gfx: zone });
    });
  }

  private cellLayerText(cell: Cell): Graphics {
    // 用粉笔画个小序号（图形点字，避免引入字体）
    const g = new Graphics();
    const cx = cell.outer.x + cell.outer.w / 2;
    const cy = -cell.outer.y - cell.outer.h * 0.72;
    const dots = digitDots(cell.index + 1);
    const s = 3.2;
    dots.forEach(([dx, dy]) => {
      g.circle(cx + dx * s, cy + dy * s, 1.4).fill({ color: 0xffffff, alpha: 0.75 });
    });
    return g;
  }

  private makePerson(color: number): Person {
    const root = new Container();
    const body = new Graphics();
    // 头
    body.circle(0, -34, 7).fill({ color: 0xffdfc4 });
    body.circle(0, -34, 7).stroke({ width: 1.4, color: 0x5a4632, alpha: 0.6 });
    // 身体
    body.moveTo(0, -26).lineTo(0, -10).stroke({ width: 5, color, cap: 'round' });
    // 手臂
    body.moveTo(-9, -20).lineTo(9, -20).stroke({ width: 3, color, cap: 'round' });
    // 腿（单脚站立姿态）
    body.moveTo(0, -10).lineTo(0, 0).stroke({ width: 3.5, color: 0x3a332c, cap: 'round' });
    root.addChild(body);
    root.visible = false;
    return { root };
  }

  // ---------- 状态同步 ----------

  update(snap: MatchSnapshot): void {
    const prevTile = this.tilePos;
    this.drawMarkers(snap);
    this.syncClickZones(snap);

    if (snap.tilePos) {
      if (!prevTile) {
        // 刚扔出：做飞行 + 滑动动画
        const start = this.ticker.lastTime;
        this.tileAnim = {
          from: { x: 0, y: -12 },
          to: { ...snap.tilePos },
          start,
          duration: 650,
        };
      } else {
        this.tilePos = { ...snap.tilePos };
      }
    } else {
      this.tilePos = null;
      this.tileAnim = null;
    }

    this.detectHopAnimation(snap);
    this.updatePeople(snap);
    this.updateAim(snap);
  }

  /** 只在人类可操作阶段开放格子点击，避免电脑回合出现误导性手型 */
  private syncClickZones(snap: MatchSnapshot): void {
    const interactive =
      snap.current === 'human' &&
      (snap.phase === 'throw' || snap.phase === 'hop-up' || snap.phase === 'hop-down');
    this.clickZones.forEach(({ gfx }) => {
      gfx.eventMode = interactive ? 'static' : 'none';
      gfx.cursor = interactive ? 'pointer' : 'default';
    });
  }

  private drawMarkers(snap: MatchSnapshot): void {
    this.markerLayer.removeChildren().forEach((c) => c.destroy());
    const g = new Graphics();
    // 高亮当前路线格
    const phase = snap.phase;
    if (phase === 'hop-up' || phase === 'hop-down' || phase === 'turn' || phase === 'pickup') {
      const route = phase === 'hop-up' ? snap.routeUp : snap.routeDown;
      route.forEach((idx, i) => {
        const cell = this.board.cells[idx];
        const isNext = (phase === 'hop-up' || phase === 'hop-down') && i === snap.routeIndex;
        const o = cell.outer;
        g.rect(o.x + 2, -o.y - o.h + 2, o.w - 4, o.h - 4).fill({
          color: isNext ? 0xffd36b : 0xffffff,
          alpha: isNext ? 0.32 : 0.1,
        });
      });
      // 瓦片格画红叉提示跳过
      if (snap.tileCell !== null) {
        const tc = this.board.cells[snap.tileCell];
        const o = tc.outer;
        g.moveTo(o.x + 8, -o.y - o.h + 8)
          .lineTo(o.x + o.w - 8, -o.y - 8)
          .moveTo(o.x + o.w - 8, -o.y - o.h + 8)
          .lineTo(o.x + 8, -o.y - 8)
          .stroke({ color: 0xe0492c, width: 3, alpha: 0.75, cap: 'round' });
      }
    }
    this.markerLayer.addChild(g);
  }

  /** 新一跳发生时（人类或电脑），从旧位置跳到新位置 */
  private detectHopAnimation(snap: MatchSnapshot): void {
    if (snap.phase !== 'hop-up' && snap.phase !== 'hop-down' && snap.phase !== 'pickup') {
      return;
    }
    const hop = snap.lastHop;
    if (!hop || hop.failReason) return;
    const key = `${snap.turnNumber}-${snap.routeIndex}-${hop.input.cell}`;
    if (key === this.lastHopKey) return;
    const prev = this.lastPersonPos[snap.current];
    const to = hop.feet[0]?.pos;
    if (to && (prev.x !== to.x || prev.y !== to.y)) {
      this.playHop(prev, to, snap.current);
    }
    this.lastPersonPos[snap.current] = { ...to };
    this.lastHopKey = key;
  }

  private updatePeople(snap: MatchSnapshot): void {
    const active = snap.current;
    (Object.keys(this.people) as PlayerId[]).forEach((id) => {
      const p = this.people[id];
      p.root.visible = true;
      if (id !== active) {
        // 等候者站在格阵左下角
        p.root.position.set(-(this.board.width / 2 + 26), -4);
        return;
      }
      p.root.alpha = 1;
      // 跳跃动画进行中由 tick 驱动位置，否则直接放到当前落点
      if (!this.hopAnim || this.hopAnim.person !== id) {
        const pos = this.activePersonPos(snap, id);
        const s = this.toScreen(pos);
        p.root.position.set(s.x, s.y);
      }
    });
  }

  private activePersonPos(snap: MatchSnapshot, id: PlayerId): Vec {
    if (snap.current === id && snap.lastHop) {
      const f = snap.lastHop.feet[0]?.pos;
      if (f) return f;
    }
    // 还没跳时站在格阵底部起点外
    return { x: 0, y: -10 };
  }

  /** 播放一次跳跃动画 */
  playHop(from: Vec, to: Vec, who: PlayerId): void {
    this.hopAnim = {
      person: who,
      from,
      to,
      start: this.ticker.lastTime,
      duration: 380,
    };
  }

  private updateAim(snap: MatchSnapshot): void {
    this.aimGfx.clear();
    if (snap.phase !== 'throw' || snap.current !== 'human') return;
    // 可扔目标格微微描边，由 UI 面板的具体选择画准星
  }

  /** 扔瓦阶段在目标格画瞄准准星与散布圈 */
  showAim(target: number, direction: number, power: number): void {
    this.aimGfx.clear();
    const cell = this.board.cells[target];
    const o = cell.outer;
    this.aimGfx
      .rect(o.x + 3, -o.y - o.h + 3, o.w - 6, o.h - 6)
      .stroke({ color: 0xffd36b, width: 2.5, alpha: 0.95 });

    // 力度越大概略散布圈（直观提示越远越不稳）
    const sigma = 5 + Math.pow(power * this.board.height, 1.28) * 0.045;
    const cy = -o.y - o.h * 0.58;
    this.aimGfx
      .circle(direction * 18, cy, Math.min(sigma, 30))
      .stroke({ color: 0xffd36b, width: 1.5, alpha: 0.55 });
  }

  clearAim(): void {
    this.aimGfx.clear();
  }

  /** 跳格阶段显示落脚点的疲劳散布圈 */
  showHopAim(cellIndex: number, fatigue: number, stance: FeetMode): void {
    this.aimGfx.clear();
    const cell = this.board.cells[cellIndex];
    const sigma = hopSigma(fatigue);
    if (stance === 'double' && cell.double) {
      cell.halves.forEach((h) => {
        const cx = h.x + h.w / 2;
        const cy = -h.y - h.h / 2;
        this.aimGfx.circle(cx, cy, Math.min(sigma, 22))
          .stroke({ color: 0x8fd0ff, width: 1.6, alpha: 0.7 });
      });
    } else {
      const cx = cell.outer.x + cell.outer.w / 2;
      const cy = -cell.outer.y - cell.outer.h / 2;
      this.aimGfx.circle(cx, cy, Math.min(sigma, 22))
        .stroke({ color: 0x8fd0ff, width: 1.6, alpha: 0.7 });
    }
  }

  // ---------- 帧动画 ----------

  private tick = (): void => {
    const now = this.ticker.lastTime;

    if (this.tileAnim) {
      const t = Math.min(1, (now - this.tileAnim.start) / this.tileAnim.duration);
      const ease = 1 - (1 - t) * (1 - t);
      const x = this.tileAnim.from.x + (this.tileAnim.to.x - this.tileAnim.from.x) * ease;
      const y = this.tileAnim.from.y + (this.tileAnim.to.y - this.tileAnim.from.y) * ease;
      this.tilePos = { x, y };
      if (t >= 1) this.tileAnim = null;
    }

    if (this.hopAnim) {
      const a = this.hopAnim;
      const t = Math.min(1, (now - a.start) / a.duration);
      const sFrom = this.toScreen(a.from);
      const sTo = this.toScreen(a.to);
      const x = sFrom.x + (sTo.x - sFrom.x) * t;
      const baseY = sFrom.y + (sTo.y - sFrom.y) * t;
      const arc = -Math.sin(t * Math.PI) * 26; // 起跳弧线
      const person = this.people[a.person];
      person.root.position.set(x, baseY + arc);
      if (t >= 1) this.hopAnim = null;
    }

    this.drawTile();
  };

  private drawTile(): void {
    this.tileGfx.clear();
    if (!this.tilePos) return;
    const s = this.toScreen(this.tilePos);
    const r = TILE_RADIUS * this.scale;
    // 瓦片投影
    this.tileGfx.ellipse(s.x, s.y + 3, r * 1.15, r * 0.5).fill({ color: 0x2b2620, alpha: 0.25 });
    // 扁瓦片本体
    this.tileGfx
      .ellipse(s.x, s.y, r * 1.25, r * 0.55)
      .fill({ color: 0xb06a3c })
      .stroke({ width: 1.4, color: 0x7a4526 });
    this.tileGfx
      .ellipse(s.x - r * 0.3, s.y - r * 0.12, r * 0.45, r * 0.2)
      .fill({ color: 0xd08a55, alpha: 0.8 });
  }
}

/** 无种子确定性伪随机，仅用于绘制地面颗粒 */
function pseudo(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** 3x5 点阵数字（1..9） */
function digitDots(n: number): [number, number][] {
  const glyphs: Record<number, string[]> = {
    1: ['010', '110', '010', '010', '111'],
    2: ['111', '001', '111', '100', '111'],
    3: ['111', '001', '111', '001', '111'],
    4: ['101', '101', '111', '001', '001'],
    5: ['111', '100', '111', '001', '111'],
    6: ['111', '100', '111', '101', '111'],
    7: ['111', '001', '010', '010', '010'],
    8: ['111', '101', '111', '101', '111'],
    9: ['111', '101', '111', '001', '111'],
  };
  const rows = glyphs[n] ?? glyphs[1];
  const dots: [number, number][] = [];
  rows.forEach((row, y) => {
    row.split('').forEach((ch, x) => {
      if (ch === '1') dots.push([x - 1, y - 2]);
    });
  });
  return dots;
}
