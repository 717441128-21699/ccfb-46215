import './styles.css';
import { renderSetup, type SetupSelection } from './ui/setupPage';
import { renderMatch } from './ui/matchPage';
import { renderRecords } from './ui/recordsPage';
import { Match } from './game/match';

type Page = 'setup' | 'match' | 'records';

const app = document.querySelector<HTMLDivElement>('#app')!;
const DEFAULT_SELECTION: SetupSelection = { layoutId: 'classic', groundId: 'cement' };
let selection: SetupSelection = { ...DEFAULT_SELECTION };
let page: Page = 'setup';
let disposePage: (() => void) | null = null;

function render(): void {
  disposePage?.();
  disposePage = null;

  app.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <h1>跳房子</h1>
        <small>瓦片 · 粉笔线 · 单脚连跳</small>
      </div>
      <nav class="nav">
        <button data-nav="setup" class="${page === 'setup' ? 'active' : ''}">画格子选场地</button>
        <button data-nav="match" class="${page === 'match' ? 'active' : ''}">对局</button>
        <button data-nav="records" class="${page === 'records' ? 'active' : ''}">比赛记录</button>
      </nav>
    </header>
    <main id="page-root"></main>
  `;

  app.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => go(btn.dataset.nav as Page));
  });

  const root = app.querySelector<HTMLElement>('#page-root')!;
  if (page === 'setup') {
    disposePage = renderSetup(root, selection, (sel) => {
      selection = sel;
      go('match');
    });
  } else if (page === 'match') {
    // 导航点“对局”等同开一局新比赛
    const match = new Match({ layoutId: selection.layoutId, groundId: selection.groundId });
    renderMatch(
      root,
      match,
      () => go('setup'),
      () => go('records'),
    );
  } else {
    renderRecords(root);
  }
}

function go(target: Page): void {
  page = target === 'match' || target === 'setup' || target === 'records' ? target : 'setup';
  render();
}

render();
