import { Application, Container, Graphics } from 'pixi.js';
import { GROUNDS, LAYOUTS, getGround } from '../game/config';
import { buildBoard } from '../game/board';

export interface SetupSelection {
  layoutId: string;
  groundId: string;
}

export function renderSetup(
  root: HTMLElement,
  initial: SetupSelection,
  onStart: (sel: SetupSelection) => void,
): () => void {
  let sel: SetupSelection = { ...initial };
  const previewApps: Application[] = [];

  root.innerHTML = `
    <div class="card" style="margin-bottom:18px">
      <p style="margin:0;color:var(--ink-soft);line-height:1.7;font-size:14px">
        瓦片压线、扔出格子、脚踩粉笔线都算失手；越远的格子落点越散，地面越光滑瓦片滑得越远。
        先选一种格子画法和一块场地，再和电脑对手一决高下。
      </p>
    </div>
    <div class="setup-layout">
      <div class="card">
        <h2 class="section-title">格子画法</h2>
        <div class="option-grid" id="layout-grid"></div>
      </div>
      <div class="card">
        <h2 class="section-title">场地地面</h2>
        <div class="option-grid" id="ground-grid"></div>
      </div>
    </div>
    <div class="start-row">
      <button class="btn btn-primary" id="start-btn">开始对局 →</button>
    </div>
  `;

  const layoutGrid = root.querySelector('#layout-grid') as HTMLElement;
  const groundGrid = root.querySelector('#ground-grid') as HTMLElement;

  LAYOUTS.forEach((layout) => {
    const btn = document.createElement('button');
    btn.className = 'option' + (layout.id === sel.layoutId ? ' selected' : '');
    btn.innerHTML = `
      <div class="preview-wrap" id="preview-${layout.id}"></div>
      <h3>${layout.name}</h3>
      <p>${layout.desc}</p>
    `;
    btn.addEventListener('click', () => {
      sel.layoutId = layout.id;
      syncSelection();
    });
    layoutGrid.appendChild(btn);
    void drawLayoutPreview(btn.querySelector('.preview-wrap') as HTMLElement, layout.id, previewApps);
  });

  GROUNDS.forEach((ground) => {
    const btn = document.createElement('button');
    btn.className = 'option' + (ground.id === sel.groundId ? ' selected' : '');
    btn.innerHTML = `
      <div class="preview-wrap" id="preview-ground-${ground.id}"></div>
      <h3>${ground.name}</h3>
      <p>${ground.desc}</p>
    `;
    btn.addEventListener('click', () => {
      sel.groundId = ground.id;
      syncSelection();
    });
    groundGrid.appendChild(btn);
    void drawGroundPreview(btn.querySelector('.preview-wrap') as HTMLElement, ground.id, previewApps);
  });

  function syncSelection(): void {
    layoutGrid.querySelectorAll('.option').forEach((el, i) => {
      el.classList.toggle('selected', LAYOUTS[i].id === sel.layoutId);
    });
    groundGrid.querySelectorAll('.option').forEach((el, i) => {
      el.classList.toggle('selected', GROUNDS[i].id === sel.groundId);
    });
  }

  root.querySelector('#start-btn')!.addEventListener('click', () => onStart(sel));

  // 返回清理函数：销毁所有缩略预览的 Pixi 应用
  return () => {
    previewApps.forEach((app) => app.destroy(true, { children: true }));
  };
}

async function drawLayoutPreview(
  host: HTMLElement,
  layoutId: string,
  apps: Application[],
): Promise<void> {
  const board = buildBoard(layoutId);
  const app = new Application();
  apps.push(app);
  await app.init({ width: host.clientWidth || 240, height: 150, background: 0x8d9296, antialias: true });
  host.appendChild(app.canvas);

  const c = new Container();
  app.stage.addChild(c);
  const scale = Math.min(
    (app.screen.width - 30) / board.width,
    (app.screen.height - 24) / board.height,
  );
  c.scale.set(scale);
  c.x = app.screen.width / 2;
  c.y = app.screen.height - 12;

  const g = new Graphics();
  board.cells.forEach((cell) => {
    const o = cell.outer;
    g.rect(o.x, -o.y - o.h, o.w, o.h).stroke({ color: 0xf8f5ec, width: 2.2, cap: 'round' });
    if (cell.divider) {
      g.moveTo(cell.divider.x, -cell.divider.y)
        .lineTo(cell.divider.x, -cell.divider.y - cell.divider.h)
        .stroke({ color: 0xf8f5ec, width: 1.8 });
    }
    if (cell.isSky) {
      g.arc(o.x + o.w / 2, -o.y - o.h, o.w / 2, Math.PI, 0)
        .stroke({ color: 0xf8f5ec, width: 2.2, cap: 'round' });
    }
  });
  c.addChild(g);
}

async function drawGroundPreview(
  host: HTMLElement,
  groundId: string,
  apps: Application[],
): Promise<void> {
  const ground = getGround(groundId);
  const app = new Application();
  apps.push(app);
  await app.init({ width: host.clientWidth || 240, height: 150, background: ground.colors.base, antialias: true });
  host.appendChild(app.canvas);

  const g = new Graphics();
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * app.screen.width;
    const y = Math.random() * app.screen.height;
    g.circle(x, y, 0.8 + Math.random() * 1.6).fill({ color: ground.colors.accent, alpha: 0.4 });
  }
  if (groundId === 'tile') {
    for (let x = 0; x < app.screen.width; x += 42) {
      g.moveTo(x, 0).lineTo(x, app.screen.height).stroke({ color: ground.colors.accent, width: 1, alpha: 0.6 });
    }
    for (let y = 0; y < app.screen.height; y += 42) {
      g.moveTo(0, y).lineTo(app.screen.width, y).stroke({ color: ground.colors.accent, width: 1, alpha: 0.6 });
    }
  }
  // 画一小段粉笔格示意
  g.rect(app.screen.width / 2 - 26, app.screen.height - 70, 52, 60)
    .stroke({ color: ground.colors.line, width: 2.2, cap: 'round' });
  app.stage.addChild(g);
}
