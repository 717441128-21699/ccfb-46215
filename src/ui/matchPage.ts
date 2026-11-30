import { Application } from 'pixi.js';
import { GameStage } from './GameStage';
import { Match, type MatchSnapshot, type Phase } from '../game/match';
import { calibratedPower } from '../game/ai';
import { FAIL_MESSAGES } from '../game/messages';
import { saveRecord } from '../game/records';
import type { FeetMode, PlayerId } from '../game/types';

const VIEW_W = 460;
const VIEW_H = 720;
const AI_DELAY = 620;

interface UiState {
  target: number;
  power: number;
  direction: number;
  stance: FeetMode;
  offsetX: number;
  offsetY: number;
}

export function renderMatch(
  root: HTMLElement,
  match: Match,
  onExit: () => void,
  onShowRecords?: () => void,
): void {
  root.innerHTML = `
    <div class="match-layout">
      <div class="stage" id="stage-host"></div>
      <div class="side-panel">
        <div class="hud">
          <div class="player" id="hud-human">
            <div class="name">你（红）</div>
            <div class="score"><span id="score-human">0</span><small> / <span id="total-cells"></span> 格</small></div>
          </div>
          <div class="player" id="hud-ai">
            <div class="name">电脑（蓝）</div>
            <div class="score"><span id="score-ai">0</span><small> / <span id="total-cells2"></span> 格</small></div>
          </div>
        </div>
        <div class="phase-banner">
          <div class="tag" id="phase-tag">阶段</div>
          <div class="main" id="phase-main">准备开始</div>
          <div class="hint" id="phase-hint"></div>
        </div>
        <div class="card" id="control-card" style="padding:16px"></div>
        <div class="card" style="padding:14px">
          <div class="section-title" style="margin-bottom:8px">比赛记录条</div>
          <div class="log-box" id="log-box"></div>
        </div>
        <button class="btn btn-ghost" id="exit-btn">认输并返回选场</button>
      </div>
    </div>
    <div class="toast" id="toast"></div>
  `;

  const total = match.cellCount;
  (root.querySelector('#total-cells') as HTMLElement).textContent = String(total);
  (root.querySelector('#total-cells2') as HTMLElement).textContent = String(total);

  const ui: UiState = {
    target: match.players.human.progress,
    power: calibratedPower(match.board, match.players.human.progress),
    direction: 0,
    stance: 'single',
    offsetX: 0,
    offsetY: 0,
  };

  let stage: GameStage | null = null;
  let app: Application | null = null;
  let aiTimer: ReturnType<typeof setTimeout> | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let saved = false;
  const startedAt = Date.now();

  const toastEl = root.querySelector('#toast') as HTMLElement;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  function toast(text: string, bad = false): void {
    toastEl.textContent = text;
    toastEl.classList.toggle('bad', bad);
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
  }

  // ---------- 初始化 Pixi 舞台 ----------
  void (async () => {
    app = new Application();
    await app.init({ width: VIEW_W, height: VIEW_H, antialias: true, background: 0x8d9296 });
    const host = root.querySelector('#stage-host') as HTMLElement;
    host.appendChild(app.canvas);
    stage = new GameStage(match.board, match.groundId, VIEW_W, VIEW_H, {
      onCellClick: (cell) => handleCellClick(cell),
    });
    app.stage.addChild(stage.root);
    stage.update(match.snapshot());

    // 容器宽度变化时按比例缩放舞台，保持整盘可见
    const hostEl = host;
    resizeObserver = new ResizeObserver(() => {
      if (!stage || !app) return;
      const w = Math.max(300, hostEl.clientWidth);
      const h = Math.round(Math.min(VIEW_H, w * (VIEW_H / VIEW_W)));
      app.renderer.resize(w, h);
      stage.resize(w, h);
    });
    resizeObserver.observe(hostEl);

    renderControls(match.snapshot());
    scheduleAiIfNeeded(match.snapshot());
  })();

  match.subscribe((snap) => {
    stage?.update(snap);
    renderHud(snap);
    renderLog(snap);
    renderControls(snap);
    if (snap.lastFail) {
      toast(FAIL_MESSAGES[snap.lastFail], true);
    }
    if (snap.phase === 'finished' && snap.winner && !saved) {
      saved = true;
      saveRecord({
        startedAt,
        finishedAt: Date.now(),
        layoutId: match.board.layout.id,
        groundId: match.groundId,
        winner: snap.winner,
        humanProgress: snap.players.human.progress,
        aiProgress: snap.players.ai.progress,
        totalCells: total,
        turnCount: snap.turnNumber,
      });
      showResultModal(snap.winner);
    }
    scheduleAiIfNeeded(snap);
  });

  function scheduleAiIfNeeded(snap: MatchSnapshot): void {
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    if (snap.phase === 'finished' || snap.current !== 'ai') return;
    aiTimer = setTimeout(() => {
      // 电脑每个动作之间留停顿，方便玩家看清
      match.aiStep();
    }, AI_DELAY);
  }

  // ---------- HUD ----------
  function renderHud(snap: MatchSnapshot): void {
    (root.querySelector('#score-human') as HTMLElement).textContent =
      String(snap.players.human.progress);
    (root.querySelector('#score-ai') as HTMLElement).textContent =
      String(snap.players.ai.progress);
    root.querySelector('#hud-human')!.classList.toggle('active', snap.current === 'human');
    root.querySelector('#hud-ai')!.classList.toggle('active', snap.current === 'ai');

    const tag = root.querySelector('#phase-tag') as HTMLElement;
    const main = root.querySelector('#phase-main') as HTMLElement;
    const hint = root.querySelector('#phase-hint') as HTMLElement;
    tag.textContent = snap.current === 'human' ? '你的回合' : '电脑回合';
    const [m, h] = phaseText(snap.phase);
    main.textContent = m;
    hint.innerHTML = h;
  }

  function phaseText(phase: Phase): [string, string] {
    switch (phase) {
      case 'throw':
        return ['扔瓦片', '选目标格，调方向和力度。越远的格子散布越大，光滑地面还会往前滑。'];
      case 'hop-up':
        return ['跳格 · 上场', '点格子或用按钮落脚。单格单脚、双格双脚；单脚连跳越多越不稳。瓦片格必须跳过。'];
      case 'turn':
        return ['到天 · 转身', '在天格转身，准备跳回来。'];
      case 'hop-down':
        return ['跳格 · 回程', '一路跳回，站到瓦片相邻格准备捡瓦。'];
      case 'pickup':
        return ['捡瓦片', '单脚站在相邻格里，弯腰把瓦片捡起来。'];
      case 'finished':
        return ['对局结束', ''];
    }
  }

  function renderLog(snap: MatchSnapshot): void {
    const box = root.querySelector('#log-box') as HTMLElement;
    box.innerHTML = snap.log
      .slice(-18)
      .map(
        (l) =>
          `<div class="log-line ${l.fail ? 'fail' : ''}"><span class="who">${
            l.player === 'human' ? '你' : '电脑'
          }</span>${escapeHtml(l.text)}</div>`,
      )
      .join('');
    box.scrollTop = box.scrollHeight;
  }

  // ---------- 控制面板 ----------
  function renderControls(snap: MatchSnapshot): void {
    const card = root.querySelector('#control-card') as HTMLElement;
    const humanTurn = snap.current === 'human' && snap.phase !== 'finished';

    if (!humanTurn) {
      card.innerHTML = `<p style="margin:0;color:var(--ink-soft);font-size:13.5px;line-height:1.7">
        ${snap.phase === 'finished' ? '对局已结束。' : '电脑正在思考与行动，请看好它的每一跳…'}
      </p>`;
      return;
    }

    if (snap.phase === 'throw') {
      const targets = match.availableTargets();
      if (!targets.includes(ui.target)) ui.target = targets[0];
      card.innerHTML = `
        <div class="control-row">
          <label>目标格</label>
          <div class="target-row">
            ${targets
              .map(
                (i) =>
                  `<button class="target-chip ${i === ui.target ? 'selected' : ''}" data-target="${i}">${
                    i + 1
                  }</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="control-row">
          <label>方向 <b id="val-dir">0</b></label>
          <input type="range" id="inp-dir" min="-100" max="100" value="${ui.direction * 100}" />
        </div>
        <div class="control-row">
          <label>力度 <b id="val-power"></b></label>
          <input type="range" id="inp-power" min="5" max="100" value="${Math.round(ui.power * 100)}" />
        </div>
        <button class="btn btn-primary" id="btn-throw" style="width:100%">扔出瓦片</button>
      `;
      bindThrowInputs(snap);
    } else if (snap.phase === 'hop-up' || snap.phase === 'hop-down') {
      const route = snap.phase === 'hop-up' ? snap.routeUp : snap.routeDown;
      const nextCell = route[snap.routeIndex];
      const cell = match.board.cells[nextCell];
      ui.stance = cell.double ? 'double' : 'single';
      card.innerHTML = `
        <div class="control-row">
          <label>下一格 <b>第 ${nextCell + 1} 格 · ${cell.double ? '双格（双脚分开）' : '单格（单脚）'}</b></label>
        </div>
        <div class="control-row">
          <label>左右瞄准 <b id="val-ox">0</b></label>
          <input type="range" id="inp-ox" min="-100" max="100" value="0" />
        </div>
        <div class="control-row">
          <label>前后瞄准 <b id="val-oy">0</b></label>
          <input type="range" id="inp-oy" min="-100" max="100" value="0" />
        </div>
        <button class="btn btn-primary" id="btn-hop" style="width:100%">跳！（也可直接点舞台上的格子）</button>
      `;
      bindHopInputs(nextCell, snap);
    } else if (snap.phase === 'turn') {
      card.innerHTML = `
        <p style="margin:0 0 12px;color:var(--ink-soft);font-size:13.5px">已经跳到天格，原地转身后沿原路跳回。</p>
        <button class="btn btn-primary" id="btn-turn" style="width:100%">转身</button>
      `;
      root.querySelector('#btn-turn')!.addEventListener('click', () => match.humanTurnAround());
    } else if (snap.phase === 'pickup') {
      card.innerHTML = `
        <p style="margin:0 0 12px;color:var(--ink-soft);font-size:13.5px">
          单脚站在第 ${(snap.pickupCell ?? 0) + 1} 格里，弯腰捡起瓦片。瞄准偏移太大会压线。
        </p>
        <div class="control-row">
          <label>站脚微调 <b id="val-px">0</b></label>
          <input type="range" id="inp-px" min="-100" max="100" value="0" />
        </div>
        <button class="btn btn-primary" id="btn-pickup" style="width:100%">单脚弯腰捡瓦片</button>
      `;
      const inp = root.querySelector('#inp-px') as HTMLInputElement;
      const val = root.querySelector('#val-px') as HTMLElement;
      inp.addEventListener('input', () => (val.textContent = String(Math.round(Number(inp.value) / 100) * 1)));
      root.querySelector('#btn-pickup')!.addEventListener('click', () => {
        match.humanPickup({
          stance: 'single',
          offsetX: Number(inp.value) / 100,
          offsetY: 0,
        });
      });
    }
  }

  function bindThrowInputs(snap: MatchSnapshot): void {
    const dir = root.querySelector('#inp-dir') as HTMLInputElement;
    const power = root.querySelector('#inp-power') as HTMLInputElement;
    const vDir = root.querySelector('#val-dir') as HTMLElement;
    const vPower = root.querySelector('#val-power') as HTMLElement;
    vPower.textContent = `${power.value}%`;
    vDir.textContent = String(Math.round(Number(dir.value) / 100) * 1);

    const refreshAim = () => {
      ui.direction = Number(dir.value) / 100;
      ui.power = Number(power.value) / 100;
      vDir.textContent = String(ui.direction.toFixed(2));
      vPower.textContent = `${power.value}%`;
      stage?.showAim(ui.target, ui.direction, ui.power);
    };
    dir.addEventListener('input', refreshAim);
    power.addEventListener('input', refreshAim);

    root.querySelectorAll<HTMLButtonElement>('.target-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        ui.target = Number(chip.dataset.target);
        // 选目标时给一个推荐力度（格心校准值），面板重建后会自动画瞄准圈
        ui.power = calibratedPower(match.board, ui.target);
        renderControls(snap);
      });
    });

    root.querySelector('#btn-throw')!.addEventListener('click', () => {
      stage?.clearAim();
      match.humanThrow({
        target: ui.target,
        power: ui.power,
        direction: ui.direction,
      });
    });
    refreshAim();
  }

  function bindHopInputs(nextCell: number, snap: MatchSnapshot): void {
    const ox = root.querySelector('#inp-ox') as HTMLInputElement;
    const oy = root.querySelector('#inp-oy') as HTMLInputElement;
    const vx = root.querySelector('#val-ox') as HTMLElement;
    const vy = root.querySelector('#val-oy') as HTMLElement;
    const fatigue = snap.players.human.fatigue;

    const refresh = () => {
      ui.offsetX = Number(ox.value) / 100;
      ui.offsetY = Number(oy.value) / 100;
      vx.textContent = ox.value;
      vy.textContent = oy.value;
      stage?.showHopAim(nextCell, fatigue, ui.stance);
    };
    ox.addEventListener('input', refresh);
    oy.addEventListener('input', refresh);

    root.querySelector('#btn-hop')!.addEventListener('click', () => doHop(nextCell));
    refresh();
  }

  function doHop(cell: number): void {
    const stance: FeetMode = match.board.cells[cell].double ? 'double' : 'single';
    match.humanHop({
      cell,
      stance,
      offsetX: ui.offsetX,
      offsetY: ui.offsetY,
    });
  }

  function handleCellClick(cell: number): void {
    const snap = match.snapshot();
    if (snap.current !== 'human') return;
    if (snap.phase === 'throw') {
      if (match.availableTargets().includes(cell)) {
        ui.target = cell;
        ui.power = calibratedPower(match.board, cell);
        renderControls(snap);
        stage?.showAim(cell, ui.direction, ui.power);
      }
      return;
    }
    if (snap.phase === 'hop-up' || snap.phase === 'hop-down') {
      const route = snap.phase === 'hop-up' ? snap.routeUp : snap.routeDown;
      if (route[snap.routeIndex] === cell) doHop(cell);
    }
  }

  // ---------- 结算弹窗 ----------
  function showResultModal(winner: PlayerId): void {
    const win = winner === 'human';
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal">
        <h2>${win ? '🎉 你赢了！' : '电脑先跳完了'}</h2>
        <p>${
          win
            ? '你先跳完了所有格子，瓦片和粉笔线都没难住你。'
            : '别灰心，调整力度和冒险节奏，再来一局。'
        }<br>比分 你 ${match.players.human.progress} : ${match.players.ai.progress} 电脑</p>
        <button class="btn btn-primary" id="modal-again">再来一局</button>
        <button class="btn btn-ghost" id="modal-records">看比赛记录</button>
      </div>
    `;
    root.appendChild(mask);
    mask.querySelector('#modal-again')!.addEventListener('click', () => {
      cleanup();
      onExit();
    });
    mask.querySelector('#modal-records')!.addEventListener('click', () => {
      cleanup();
      if (onShowRecords) {
        onShowRecords();
      } else {
        onExit();
      }
    });
  }

  function cleanup(): void {
    if (aiTimer) clearTimeout(aiTimer);
    if (toastTimer) clearTimeout(toastTimer);
    resizeObserver?.disconnect();
    stage?.destroy();
    app?.destroy(true, { children: true });
  }

  root.querySelector('#exit-btn')!.addEventListener('click', () => {
    cleanup();
    onExit();
  });

  renderHud(match.snapshot());
  renderLog(match.snapshot());
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string,
  );
}
