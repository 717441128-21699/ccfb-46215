import { getGround, getLayout } from './config';
import type { PlayerId } from './types';

export interface MatchRecord {
  id: string;
  startedAt: number;
  finishedAt: number;
  layoutId: string;
  groundId: string;
  winner: PlayerId;
  humanProgress: number;
  aiProgress: number;
  totalCells: number;
  turnCount: number;
}

const STORAGE_KEY = 'hopscotch-records-v1';
const MAX_RECORDS = 30;

export function saveRecord(rec: Omit<MatchRecord, 'id'>): MatchRecord {
  const full: MatchRecord = {
    ...rec,
    id: `${rec.startedAt}-${Math.floor(Math.random() * 1e6)}`,
  };
  const list = loadRecords();
  list.unshift(full);
  const trimmed = list.slice(0, MAX_RECORDS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // 隐私模式等场景下静默降级
  }
  return full;
}

export function loadRecords(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MatchRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearRecords(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function describeRecord(rec: MatchRecord): {
  layoutName: string;
  groundName: string;
  result: string;
  duration: string;
} {
  const seconds = Math.max(1, Math.round((rec.finishedAt - rec.startedAt) / 1000));
  const mm = Math.floor(seconds / 60);
  const ss = String(seconds % 60).padStart(2, '0');
  return {
    layoutName: getLayout(rec.layoutId).name,
    groundName: getGround(rec.groundId).name,
    result: rec.winner === 'human' ? '获胜' : '落败',
    duration: `${mm}:${ss}`,
  };
}
