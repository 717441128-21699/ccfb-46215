import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearRecords,
  describeRecord,
  loadRecords,
  saveRecord,
  type MatchRecord,
} from '../src/game/records';

// node 环境无 localStorage，用内存桩模拟
const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

function rec(over: Partial<MatchRecord> = {}): Omit<MatchRecord, 'id'> {
  return {
    startedAt: 1_700_000_000_000,
    finishedAt: 1_700_000_000_000 + 95_000,
    layoutId: 'classic',
    groundId: 'tile',
    winner: 'human',
    humanProgress: 8,
    aiProgress: 5,
    totalCells: 8,
    turnCount: 24,
    ...over,
  };
}

describe('比赛记录', () => {
  beforeEach(() => {
    store.clear();
    clearRecords();
  });

  it('保存后能读回，且新记录排在最前', () => {
    saveRecord(rec({ winner: 'ai' }));
    const saved = saveRecord(rec({ winner: 'human' }));
    const list = loadRecords();
    expect(list).toHaveLength(2);
    expect(list[0].id).toBe(saved.id);
    expect(list[0].winner).toBe('human');
  });

  it('最多保留 30 场', () => {
    for (let i = 0; i < 35; i++) {
      saveRecord(rec({ startedAt: 1_700_000_000_000 + i }));
    }
    expect(loadRecords()).toHaveLength(30);
  });

  it('描述信息含中文画法、地面、胜负和时长', () => {
    const saved = saveRecord(rec());
    const d = describeRecord(saved);
    expect(d.layoutName).toBe('经典八字阵');
    expect(d.groundName).toBe('光滑地砖广场');
    expect(d.result).toBe('获胜');
    expect(d.duration).toMatch(/^\d+:\d{2}$/);
  });

  it('清空后读取为空数组', () => {
    saveRecord(rec());
    clearRecords();
    expect(loadRecords()).toEqual([]);
  });

  it('损坏的存储数据被安全降级为空数组', () => {
    store.set('hopscotch-records-v1', '{not-json');
    expect(loadRecords()).toEqual([]);
  });
});
