import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type FocusChildRow, focusView, type Graph, matchesFilter, memberRowIds } from './graph';

export const BASE_W = 280;
export const BASE_H = 182;
export const TRANSITION_MS = 520;

export const ROLE_SCALE = {
  focus: 1.0,
  sibling: 0.78,
  parent: 0.74,
  child: 0.66,
  contact: 0.55,
} as const;

export type Role = keyof typeof ROLE_SCALE;
export type GraphMode = 'network' | 'hierarchy';
export type Viewport = { readonly width: number; readonly height: number };

export type LayoutOptions = {
  readonly filter: string;
  /** Which row to render below the focus in hierarchy view. */
  readonly focusChildRow: FocusChildRow;
  /** Group we navigated from, when focus is a membership-only member. */
  readonly navigationPrevId: string | null;
};

export type LayoutNode = {
  readonly id: string;
  readonly role: Role;
  readonly cx: number;
  readonly cy: number;
  readonly opacity: number;
  readonly dimmed?: boolean;
  readonly hidden?: boolean;
  readonly exiting?: boolean;
  readonly entering?: boolean;
  readonly scale?: number;
  readonly compact?: boolean;
};

type LayoutResult = { readonly nodes: LayoutNode[]; readonly collapseTo: { cx: number; cy: number } };

/** One card per id. */
function push(nodes: LayoutNode[], seen: Set<string>, node: LayoutNode): void {
  if (seen.has(node.id)) return;
  seen.add(node.id);
  nodes.push(node);
}

// ─── Hierarchy layout: parent above, siblings beside, child row below ──────

export function computeHierarchyLayout(
  graph: Graph,
  focusId: string,
  { width, height }: Viewport,
  options: LayoutOptions,
): LayoutResult {
  const view = focusView(graph, focusId, {
    navigationPrevId: options.navigationPrevId,
    preferredRow: options.focusChildRow,
  });
  const parentY = height * 0.155;
  const focusY = height * 0.5;
  const childY = height * 0.845;
  const cx0 = width / 2;
  const result: LayoutNode[] = [];
  const seen = new Set<string>();
  // No real measurement yet → render nothing, so cards never fly in from a guessed size.
  if (!graph.getNode(focusId) || !width || !height) return { nodes: result, collapseTo: { cx: cx0, cy: focusY } };

  const filterActive = options.filter.trim() !== '';
  const dim = (id: string) => filterActive && id !== focusId && !matchesFilter(graph, id, options.filter);

  push(result, seen, { id: focusId, role: 'focus', cx: cx0, cy: focusY, opacity: 1 });

  if (view.parentId) {
    push(result, seen, {
      id: view.parentId,
      role: 'parent',
      cx: cx0,
      cy: parentY,
      opacity: 1,
      dimmed: dim(view.parentId),
    });
  }

  const childIds = view.childIds;
  if (childIds.length > 0) {
    const childW = BASE_W * ROLE_SCALE.child;
    const maxRowWidth = Math.min(width - 80, childIds.length * (childW + 22));
    let step = 0;
    if (childIds.length > 1) {
      step = (maxRowWidth - childW) / (childIds.length - 1);
      step = Math.min(step, childW + 56);
      step = Math.max(step, childW * 0.7); // allow slight overlap if super crowded
    }
    const startX = cx0 - (step * (childIds.length - 1)) / 2;
    childIds.forEach((id, i) => {
      push(result, seen, { id, role: 'child', cx: startX + i * step, cy: childY, opacity: 1, dimmed: dim(id) });
    });
  }

  // Siblings: who appears comes from the view; x uses their index in the ordered list.
  const hierarchySiblings = graph.getOrderedSiblings(focusId);
  const siblingSet = new Set(view.siblingIds);
  const members = view.parentId ? memberRowIds(graph, view.parentId) : [];
  const useMembers = view.siblingIds.some((id) => !hierarchySiblings.list.includes(id)) && members.includes(focusId);
  const sibList = useMembers ? members : hierarchySiblings.list;
  const selfIdx = useMembers ? members.indexOf(focusId) : hierarchySiblings.selfIdx;
  const sibW = BASE_W * ROLE_SCALE.sibling;
  const sibStep = (BASE_W * ROLE_SCALE.focus) / 2 + 36 + sibW / 2;
  const sibSubStep = sibW + 28;

  for (let i = 0; i < sibList.length; i++) {
    if (i === selfIdx || !siblingSet.has(sibList[i])) continue;
    const offset = i - selfIdx;
    const dist = Math.abs(offset);
    const x = cx0 + Math.sign(offset) * (sibStep + sibSubStep * (dist - 1));
    // Fade with distance; cards past the viewport edge fade more.
    const edgeDist = Math.max(0, Math.abs(x - cx0) - (width / 2 - sibW / 2 - 12));
    const baseOpacity = Math.max(0.35, 1 - (dist - 1) * 0.22);
    const edgeOpacity = edgeDist > 0 ? Math.max(0.05, 1 - edgeDist / 120) : 1;
    push(result, seen, {
      id: sibList[i],
      role: 'sibling',
      cx: x,
      cy: focusY,
      opacity: baseOpacity * edgeOpacity,
      dimmed: dim(sibList[i]),
    });
  }

  return { nodes: result, collapseTo: { cx: cx0, cy: focusY } };
}

// ─── Network layout: focus in the centre, neighbours ringed around it ──────

/** Ring angle of visible contact `i` of `n` (top first, clockwise). */
export function networkRingAngle(i: number, n: number): number {
  return -Math.PI / 2 + (2 * Math.PI * i) / Math.max(n, 1);
}

export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

const ARROW_ANGLE: Record<ArrowKey, number> = {
  ArrowUp: -Math.PI / 2,
  ArrowRight: 0,
  ArrowDown: Math.PI / 2,
  ArrowLeft: Math.PI,
};

/** Index of the ring contact whose angle best matches the arrow's direction. */
export function networkArrowTargetIndex(count: number, key: ArrowKey): number | null {
  if (count <= 0) return null;
  let best = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (let i = 0; i < count; i++) {
    const raw = networkRingAngle(i, count) - ARROW_ANGLE[key];
    const diff = Math.abs(Math.atan2(Math.sin(raw), Math.cos(raw)));
    if (diff < bestDiff - 1e-9) {
      bestDiff = diff;
      best = i;
    }
  }
  return best;
}

const SCALE_LADDER = [0.62, 0.55, 0.46, 0.4, 0.34, 0.28, 0.24, 0.2, 0.17];

function startScaleIndex(n: number): number {
  if (n <= 5) return 0;
  if (n <= 10) return 1;
  if (n <= 16) return 2;
  if (n <= 28) return 3;
  if (n <= 50) return 4;
  if (n <= 100) return 5;
  if (n <= 200) return 6;
  return 7;
}

export function computeNetworkLayout(
  graph: Graph,
  focusId: string,
  { width, height }: Viewport,
  options: LayoutOptions,
): LayoutResult {
  const cx0 = width / 2;
  const cy0 = height / 2;
  const result: LayoutNode[] = [];
  const seen = new Set<string>();
  if (!graph.getNode(focusId) || !width || !height) return { nodes: result, collapseTo: { cx: cx0, cy: cy0 } };

  push(result, seen, { id: focusId, role: 'focus', cx: cx0, cy: cy0, opacity: 1 });

  const all = graph.getNetworkNeighbors(focusId);
  const visible = all.filter((id) => matchesFilter(graph, id, options.filter));
  const hidden = all.filter((id) => !matchesFilter(graph, id, options.filter));
  const N = visible.length;
  const focusW = BASE_W * ROLE_SCALE.focus;
  const focusH = BASE_H * ROLE_SCALE.focus;
  const focusGap = 16;

  // Contacts ring the focus at a uniform *edge* distance: each centre is pushed along its ray until the gap
  // to the focus rectangle is `focusGap` (ring k adds k·ringStep). Returns null if it falls off-stage.
  function attempt(scaleIdx: number, K: number, allowOffscreen: boolean) {
    const scale = SCALE_LADDER[scaleIdx];
    const cw = BASE_W * scale;
    const ch = BASE_H * scale;
    const hwSum = focusW / 2 + cw / 2;
    const hhSum = focusH / 2 + ch / 2;
    const safeW = (width - cw) / 2 - 18;
    const safeH = (height - ch) / 2 - 18;
    const ringStep = Math.max(ch * 0.95 + 14, 56);
    // Single-ring layouts breathe with count by pushing slightly outward.
    const breath = K === 1 ? Math.min(120, Math.max(0, N - 3) * 14) : 0;
    const radiusAt = (angle: number, gap: number) => {
      const c = Math.abs(Math.cos(angle));
      const s = Math.abs(Math.sin(angle));
      return Math.min(c > 1e-6 ? (hwSum + gap) / c : Infinity, s > 1e-6 ? (hhSum + gap) / s : Infinity);
    };

    const positions = visible.map((_, i) => {
      const angle = networkRingAngle(i, N);
      const R = radiusAt(angle, focusGap + breath + (i % K) * ringStep);
      return { cx: cx0 + R * Math.cos(angle), cy: cy0 + R * Math.sin(angle) };
    });

    if (!allowOffscreen && positions.some((p) => Math.abs(p.cx - cx0) > safeW + 4 || Math.abs(p.cy - cy0) > safeH + 4))
      return null;

    let overlaps = 0;
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const dx = Math.abs(positions[i].cx - positions[j].cx);
        const dy = Math.abs(positions[i].cy - positions[j].cy);
        if (dx < cw + 6 && dy < ch + 6) overlaps++;
      }
    }
    return { positions, scale, overlaps };
  }

  // Prefer the largest scale and fewest rings with zero overlaps; else the fewest collisions seen.
  let chosen: ReturnType<typeof attempt> = null;
  let fallback: ReturnType<typeof attempt> = null;
  for (let s = startScaleIndex(N); s < SCALE_LADDER.length && !chosen; s++) {
    for (let K = 1; K <= 6; K++) {
      const r = attempt(s, K, false);
      if (!r) continue;
      if (r.overlaps === 0) {
        chosen = r;
        break;
      }
      if (!fallback || r.overlaps < fallback.overlaps) fallback = r;
    }
  }
  chosen = chosen ?? fallback ?? attempt(SCALE_LADDER.length - 1, 5, true);
  if (!chosen) return { nodes: result, collapseTo: { cx: cx0, cy: cy0 } };

  const { positions, scale } = chosen;
  const compact = scale < 0.42;
  visible.forEach((id, i) => {
    push(result, seen, { id, role: 'contact', ...positions[i], opacity: 1, scale, compact });
  });
  // Filtered-out contacts stay in the render set, collapsed at the centre, so they animate back.
  for (const id of hidden) {
    push(result, seen, { id, role: 'contact', cx: cx0, cy: cy0, opacity: 0, hidden: true, scale, compact });
  }
  return { nodes: result, collapseTo: { cx: cx0, cy: cy0 } };
}

// ─── Animation ──────────────────────────────────────────────────────────────

export function rectEdgeFromCenter(c: { x: number; y: number }, hw: number, hh: number, dx: number, dy: number) {
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (adx < 1e-6 && ady < 1e-6) return { x: c.x, y: c.y };
  const t = Math.min(adx < 1e-6 ? Infinity : hw / adx, ady < 1e-6 ? Infinity : hh / ady);
  return { x: c.x + t * dx, y: c.y + t * dy };
}

/** Keeps cards that left the layout around (collapsing to the centre) until their exit transition ends. */
export function useAnimatedLayout(
  graph: Graph,
  mode: GraphMode,
  focusId: string,
  viewport: Viewport,
  options: LayoutOptions,
) {
  const { nodes: layout, collapseTo } = useMemo(
    () =>
      mode === 'network'
        ? computeNetworkLayout(graph, focusId, viewport, options)
        : computeHierarchyLayout(graph, focusId, viewport, options),
    [graph, mode, focusId, viewport, options],
  );

  const [renderSet, setRenderSet] = useState<LayoutNode[]>(() => layout);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    const live = new Map(layout.map((n) => [n.id, n]));
    setRenderSet((prev) => {
      const next = new Map<string, LayoutNode>();
      for (const n of prev) {
        const l = live.get(n.id);
        next.set(n.id, l ? { ...l, entering: false } : { ...n, ...collapseTo, opacity: 0, exiting: true });
      }
      for (const n of layout) if (!next.has(n.id)) next.set(n.id, { ...n, entering: true });
      return [...next.values()];
    });

    if (exitTimer.current) clearTimeout(exitTimer.current);
    exitTimer.current = setTimeout(() => setRenderSet((prev) => prev.filter((n) => !n.exiting)), TRANSITION_MS + 60);
    return () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    };
  }, [layout, collapseTo.cx, collapseTo.cy]);

  return renderSet;
}
