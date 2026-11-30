import type { Vec } from './types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export function dist(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** 圆与矩形是否相交（含相切，用来判压线） */
export function circleIntersectsRect(c: Circle, r: Rect): boolean {
  const nx = clamp(c.x, r.x, r.x + r.w);
  const ny = clamp(c.y, r.y, r.y + r.h);
  return (c.x - nx) ** 2 + (c.y - ny) ** 2 <= c.r ** 2;
}

/** 圆心是否严格在矩形内部（不含边界） */
export function pointInRect(p: Vec, r: Rect): boolean {
  return p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
}

/** 圆整体是否都在矩形内部（离四边至少一个半径） */
export function circleInsideRect(c: Circle, r: Rect): boolean {
  return (
    c.x - c.r > r.x &&
    c.x + c.r < r.x + r.w &&
    c.y - c.r > r.y &&
    c.y + c.r < r.y + r.h
  );
}

/** 点到矩形边界的最近距离（点在内部时为负，取到最近边的距离） */
export function pointToRectEdge(p: Vec, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
  const outside = Math.hypot(dx, dy);
  if (outside > 0) return outside;
  return -Math.min(p.x - r.x, r.x + r.w - p.x, p.y - r.y, r.y + r.h - p.y);
}

/** 圆与半圆是否相交：半圆为矩形顶边之上的上半圆，直径等于矩形宽 */
export function circleIntersectsSemi(c: Circle, base: Rect): boolean {
  const cx = base.x + base.w / 2;
  const cy = base.y + base.h;
  const r = base.w / 2;
  // 与直径边相交
  if (circleIntersectsRect(c, { x: base.x, y: cy - 0.001, w: base.w, h: 0.002 })) {
    return true;
  }
  // 与圆弧相交
  const d = Math.hypot(c.x - cx, c.y - cy);
  return c.y >= cy && d <= r + c.r && d >= r - c.r;
}

/** 圆是否整体落在半圆内部 */
export function circleInsideSemi(c: Circle, base: Rect): boolean {
  const cx = base.x + base.w / 2;
  const cy = base.y + base.h;
  const r = base.w / 2;
  if (c.y - c.r <= cy) return false;
  return Math.hypot(c.x - cx, c.y - cy) + c.r < r;
}

/** 点是否在半圆内 */
export function pointInSemi(p: Vec, base: Rect): boolean {
  const cx = base.x + base.w / 2;
  const cy = base.y + base.h;
  const r = base.w / 2;
  return p.y > cy && Math.hypot(p.x - cx, p.y - cy) < r;
}
