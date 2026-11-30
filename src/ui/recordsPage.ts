import { clearRecords, describeRecord, loadRecords, type MatchRecord } from '../game/records';

export function renderRecords(root: HTMLElement): void {
  const records = loadRecords();

  if (records.length === 0) {
    root.innerHTML = `
      <div class="card">
        <h2 class="section-title">比赛记录</h2>
        <div class="empty">还没有对局记录，先去画格子选场地，开一局吧。</div>
      </div>
    `;
    return;
  }

  const wins = records.filter((r) => r.winner === 'human').length;
  const winRate = Math.round((wins / records.length) * 100);
  const avgTurns = Math.round(records.reduce((a, r) => a + r.turnCount, 0) / records.length);
  const bestProgress = Math.max(...records.map((r) => r.humanProgress));

  root.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><div class="num">${records.length}</div><div class="lbl">总场次</div></div>
      <div class="stat"><div class="num">${winRate}%</div><div class="lbl">胜率</div></div>
      <div class="stat"><div class="num">${avgTurns}</div><div class="lbl">平均回合数</div></div>
      <div class="stat"><div class="num">${bestProgress}</div><div class="lbl">最远推进（格）</div></div>
    </div>
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <h2 class="section-title" style="margin:0">历史对局（最近 ${records.length} 场）</h2>
        <button class="btn btn-ghost" id="clear-btn" style="padding:7px 14px;font-size:13px">清空记录</button>
      </div>
      <div style="overflow-x:auto">
        <table class="records-table">
          <thead>
            <tr>
              <th>时间</th><th>结果</th><th>格子画法</th><th>场地</th>
              <th>比分（你:电脑）</th><th>回合数</th><th>用时</th>
            </tr>
          </thead>
          <tbody>
            ${records.map(row).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelector('#clear-btn')!.addEventListener('click', () => {
    if (confirm('确定清空全部比赛记录吗？')) {
      clearRecords();
      renderRecords(root);
    }
  });
}

function row(rec: MatchRecord): string {
  const d = describeRecord(rec);
  const date = new Date(rec.startedAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return `
    <tr>
      <td>${time}</td>
      <td><span class="badge ${rec.winner === 'human' ? 'win' : 'lose'}">${d.result}</span></td>
      <td>${d.layoutName}</td>
      <td>${d.groundName}</td>
      <td>${rec.humanProgress} : ${rec.aiProgress}</td>
      <td>${rec.turnCount}</td>
      <td>${d.duration}</td>
    </tr>
  `;
}
