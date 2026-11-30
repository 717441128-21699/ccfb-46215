import type { FailReason, PlayerId } from './types';

export const FAIL_MESSAGES: Record<FailReason, string> = {
  'tile-line': '瓦片压到粉笔线，失手！',
  'tile-out': '瓦片扔出格子外，失手！',
  'foot-line': '脚踩到粉笔线，失手！',
  'foot-out': '脚跳出格阵外，失手！',
  'two-feet-single': '单格里落下两只脚，失手！',
  'one-foot-double': '双格里只落了一只脚，失手！',
  'land-on-tile': '落脚在瓦片所在格，失手！',
  'pickup-stance': '捡瓦片时没有单脚站立，失手！',
  'pickup-adjacent': '捡瓦片时没站在相邻格里，失手！',
};

export function throwJudgeToReason(kind: 'line' | 'out'): FailReason {
  return kind === 'line' ? 'tile-line' : 'tile-out';
}

export function playerLabel(id: PlayerId): string {
  return id === 'human' ? '你' : '电脑对手';
}
