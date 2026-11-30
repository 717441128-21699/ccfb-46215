// 跳房子引擎共用类型（世界坐标系：y 轴向上，原点在格阵底部中央）
export interface Vec {
  x: number;
  y: number;
}

export type PlayerId = 'human' | 'ai';

export type FeetMode = 'single' | 'double';

/** 瓦片/脚的判定结果 */
export type JudgeKind = 'ok' | 'line' | 'out' | 'tile';

export interface JudgeResult {
  kind: JudgeKind;
  cellIndex: number | null;
}

/** 失手原因（中文文案见 messages.ts） */
export type FailReason =
  | 'tile-line'
  | 'tile-out'
  | 'foot-line'
  | 'foot-out'
  | 'two-feet-single'
  | 'one-foot-double'
  | 'land-on-tile'
  | 'pickup-stance'
  | 'pickup-adjacent';

export interface LogEntry {
  id: number;
  player: PlayerId;
  text: string;
  fail: boolean;
}

export interface GroundConfig {
  id: string;
  name: string;
  desc: string;
  /** 摩擦系数，越大越涩、滑得越近 */
  friction: number;
  /** 滑行动力系数，越大滑得越远 */
  slideCoef: number;
  colors: {
    base: number;
    accent: number;
    line: number;
  };
}

export interface LayoutConfig {
  id: string;
  name: string;
  desc: string;
  cellW: number;
  cellH: number;
  pitch: number;
  totalW: number;
}
