import type { GroundConfig, LayoutConfig } from './types';

// 三种地面：越光滑滑得越远
export const GROUNDS: GroundConfig[] = [
  {
    id: 'cement',
    name: '老小区水泥地',
    desc: '粗糙涩脚，瓦片落地后只滑一小段',
    friction: 0.92,
    slideCoef: 0.7,
    colors: { base: 0x9aa0a3, accent: 0x7f8589, line: 0xf2f0e6 },
  },
  {
    id: 'asphalt',
    name: '学校柏油场',
    desc: '颗粒中等，滑行距离中规中矩',
    friction: 0.8,
    slideCoef: 1.1,
    colors: { base: 0x3d4248, accent: 0x33383d, line: 0xf4f1e3 },
  },
  {
    id: 'tile',
    name: '光滑地砖广场',
    desc: '光可鉴人，瓦片落地能溜出去老远',
    friction: 0.62,
    slideCoef: 1.8,
    colors: { base: 0xc9b8a0, accent: 0xb6a489, line: 0xffffff },
  },
];

// 三种格子画法（双格为左右并排，单格居中）
export const LAYOUTS: LayoutConfig[] = [
  {
    id: 'classic',
    name: '经典八字阵',
    desc: '单双交替、顶端半圆“天”，共 8 格',
    cellW: 70,
    cellH: 95,
    pitch: 100,
    totalW: 150,
  },
  {
    id: 'long',
    name: '长龙连跳阵',
    desc: '前段连排单格考验单脚耐力，共 9 格',
    cellW: 66,
    cellH: 92,
    pitch: 97,
    totalW: 142,
  },
  {
    id: 'wide',
    name: '宽双格回旋阵',
    desc: '双格更宽、节奏多变，共 7 格',
    cellW: 78,
    cellH: 100,
    pitch: 105,
    totalW: 172,
  },
];

// 每种画法的单/双排布，最后一格恒为半圆“天”（double）
export const LAYOUT_PATTERNS: Record<string, boolean[]> = {
  // true = 双格, false = 单格
  classic: [false, true, false, true, false, false, true, true],
  long: [false, false, false, true, false, true, false, false, true],
  wide: [true, false, true, false, true, false, true],
};

export function getGround(id: string): GroundConfig {
  return GROUNDS.find((g) => g.id === id) ?? GROUNDS[0];
}

export function getLayout(id: string): LayoutConfig {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
}
