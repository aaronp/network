import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type FocusChildRow, focusView, type Graph, matchesFilter } from './graph';
import {
  BASE_H,
  BASE_W,
  type GraphMode,
  type LayoutNode,
  type LayoutOptions,
  ROLE_SCALE,
  rectEdgeFromCenter,
  TRANSITION_MS,
  useAnimatedLayout,
} from './layout';
import { kindLabelColor, monogram, nodeAccent, plural } from './visual';

type StageProps = {
  readonly graph: Graph;
  readonly mode: GraphMode;
  readonly focusId: string;
  readonly options: LayoutOptions;
  readonly onSelect: (id: string) => void;
  readonly onFocusChildRowChange: (row: FocusChildRow) => void;
};

/** Animated card stage for both the network (ring) and hierarchy (parent/siblings/children) views. */
export function Stage({ graph, mode, focusId, options, onSelect, onFocusChildRowChange }: StageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0)
        setViewport((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const renderSet = useAnimatedLayout(graph, mode, focusId, viewport, options);

  const registerRef = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) cardRefs.current.set(id, el);
    else cardRefs.current.delete(id);
  }, []);

  const empty =
    mode === 'network'
      ? emptyMessage(
          graph.getNetworkNeighbors(focusId).filter((id) => matchesFilter(graph, id, options.filter)).length,
          graph.getNetworkNeighbors(focusId).length,
          options.filter,
        )
      : null;

  return (
    <div ref={stageRef} className="stage relative h-full w-full overflow-hidden">
      <ConnectionLines
        graph={graph}
        mode={mode}
        focusId={focusId}
        options={options}
        cardRefs={cardRefs}
        stageRef={stageRef}
      />
      {renderSet.map((node) => (
        <Card
          key={node.id}
          graph={graph}
          node={node}
          focusChildRow={options.focusChildRow}
          onSelect={onSelect}
          onFocusChildRowChange={onFocusChildRowChange}
          registerRef={registerRef}
        />
      ))}
      {empty ? (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 font-mono text-[11px]"
          style={{ left: '50%', top: viewport.height / 2 + (BASE_H * ROLE_SCALE.focus) / 2 + 28, color: 'var(--ink-faint)' }}
        >
          {empty}
        </div>
      ) : null}
    </div>
  );
}

function emptyMessage(visible: number, total: number, filter: string): string | null {
  if (total === 0) return 'No connections recorded.';
  if (visible === 0) return `No contacts match "${filter.trim()}".`;
  return null;
}

type CardProps = {
  readonly graph: Graph;
  readonly node: LayoutNode;
  readonly focusChildRow: FocusChildRow;
  readonly onSelect: (id: string) => void;
  readonly onFocusChildRowChange: (row: FocusChildRow) => void;
  readonly registerRef: (id: string, el: HTMLDivElement | null) => void;
};

function Card({ graph, node, focusChildRow, onSelect, onFocusChildRowChange, registerRef }: CardProps) {
  const data = graph.getNode(node.id);
  if (!data) return null;

  const accent = nodeAccent(node.id, data.kind);
  const scale = node.scale ?? ROLE_SCALE[node.role];
  const isFocus = node.role === 'focus';
  const interactive = !node.exiting && !node.hidden;
  const { delegateIds, memberIds } = focusView(graph, node.id);

  return (
    // biome-ignore lint/a11y/useSemanticElements: positioned card shell containing buttons
    <div
      ref={(el) => registerRef(node.id, el)}
      data-card-id={node.id}
      className={`card group ${interactive ? '' : 'pointer-events-none'}`}
      style={{
        width: BASE_W,
        height: BASE_H,
        transform: `translate3d(${node.cx}px, ${node.cy}px, 0) scale(${scale}) translate(-50%, -50%)`,
        opacity: node.opacity * (node.dimmed ? 0.35 : 1),
        transition: `transform ${TRANSITION_MS}ms cubic-bezier(.32,.72,.24,1), opacity 360ms cubic-bezier(.32,.72,.24,1)`,
        // Non-focus cards sit above the focus so parent/children stay clickable on short viewports.
        zIndex: isFocus ? 4 : 6,
      }}
      role="button"
      tabIndex={interactive ? 0 : -1}
      onClick={interactive ? () => onSelect(node.id) : undefined}
      onKeyDown={(e) => {
        if (interactive && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect(node.id);
        }
      }}
    >
      <div className={`card-inner ${isFocus ? 'focus' : ''}`} style={data.color ? { background: data.color } : undefined}>
        <div className="absolute inset-0 flex flex-col gap-3 px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[14px] text-sm font-semibold"
              style={{
                background: `oklch(0.96 0.02 ${accent.hue})`,
                color: `oklch(${accent.l} ${accent.c} ${accent.hue})`,
                border: `1px solid oklch(0.92 0.04 ${accent.hue})`,
              }}
            >
              {data.avatar ? <img src={data.avatar} alt="" className="h-full w-full object-cover" /> : monogram(data.name)}
            </div>
            <div
              className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-tight"
              style={{ color: 'var(--ink)' }}
            >
              {data.name}
            </div>
          </div>
          <div
            className="mt-auto flex items-center justify-between gap-2 whitespace-nowrap text-[11.5px]"
            style={{ color: 'var(--ink-quiet)' }}
          >
            <span className="capitalize" style={{ color: kindLabelColor(data.kind) }}>
              {data.kind}
            </span>
            {isFocus ? (
              <ChildRowToggle
                delegates={delegateIds.length}
                members={memberIds.length}
                active={focusChildRow}
                onChange={onFocusChildRowChange}
              />
            ) : (
              <span>{footerStat(data.kind, graph.getAssociations(node.id).length, delegateIds.length, memberIds.length)}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );

}

function footerStat(kind: string, associations: number, delegates: number, members: number): string | null {
  if (kind === 'group' && members > 0) return plural(members, 'member');
  if (kind === 'group' && delegates > 0) return plural(delegates, 'delegate');
  if (kind === 'person' && associations > 0) return `${associations} linked`;
  return null;
}

function ChildRowToggle({
  delegates,
  members,
  active,
  onChange,
}: {
  readonly delegates: number;
  readonly members: number;
  readonly active: FocusChildRow;
  readonly onChange: (row: FocusChildRow) => void;
}) {
  if (delegates === 0 && members === 0) return null;
  if (delegates === 0) return <span>{plural(members, 'member')}</span>;
  if (members === 0) return <span>{plural(delegates, 'delegate')}</span>;

  const button = (row: FocusChildRow, label: string) => (
    <button
      type="button"
      className={row === active ? 'underline underline-offset-2' : 'hover:opacity-80'}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onChange(row);
      }}
    >
      {label}
    </button>
  );
  return (
    <span className="inline-flex items-center gap-2">
      {button('delegates', plural(delegates, 'delegate'))}
      {button('members', plural(members, 'member'))}
    </span>
  );
}

// ─── Connection lines (redrawn every frame from live card rects, so they follow the animation) ──

type LineSpec = { readonly id: string; readonly upperId: string; readonly lowerId: string; readonly spoke: boolean };

function lineSpecs(graph: Graph, mode: GraphMode, focusId: string, options: LayoutOptions): LineSpec[] {
  if (mode === 'network') {
    return graph
      .getNetworkNeighbors(focusId)
      .filter((id) => matchesFilter(graph, id, options.filter))
      .map((id) => ({ id: `spoke:${focusId}->${id}`, upperId: focusId, lowerId: id, spoke: true }));
  }
  const view = focusView(graph, focusId, {
    navigationPrevId: options.navigationPrevId,
    preferredRow: options.focusChildRow,
  });
  const out: LineSpec[] = [];
  if (view.parentId) out.push({ id: `line:${view.parentId}->${focusId}`, upperId: view.parentId, lowerId: focusId, spoke: false });
  for (const id of view.childIds) out.push({ id: `line:${focusId}->${id}`, upperId: focusId, lowerId: id, spoke: false });
  return out;
}

function pathFor(spec: LineSpec, stage: DOMRect, u: DOMRect, l: DOMRect): string {
  const uc = { x: u.left + u.width / 2 - stage.left, y: u.top + u.height / 2 - stage.top };
  const lc = { x: l.left + l.width / 2 - stage.left, y: l.top + l.height / 2 - stage.top };
  const f = (n: number) => n.toFixed(1);

  if (spec.spoke) {
    const dx = lc.x - uc.x;
    const dy = lc.y - uc.y;
    const a = rectEdgeFromCenter(uc, u.width / 2 + 2, u.height / 2 + 2, dx, dy);
    const b = rectEdgeFromCenter(lc, l.width / 2 + 2, l.height / 2 + 2, -dx, -dy);
    return `M ${f(a.x)} ${f(a.y)} L ${f(b.x)} ${f(b.y)}`;
  }

  let [x1, y1, x2, y2] = [uc.x, uc.y, lc.x, lc.y];
  if (u.bottom <= l.top + 2) [y1, y2] = [u.bottom - stage.top, l.top - stage.top];
  else if (l.bottom <= u.top + 2) [x1, y1, x2, y2] = [lc.x, l.bottom - stage.top, uc.x, u.top - stage.top];
  const reach = Math.max(28, Math.min(140, Math.abs(y2 - y1) * 0.55));
  return `M ${f(x1)} ${f(y1)} C ${f(x1)} ${f(y1 + reach)}, ${f(x2)} ${f(y2 - reach)}, ${f(x2)} ${f(y2)}`;
}

function ConnectionLines({
  graph,
  mode,
  focusId,
  options,
  cardRefs,
  stageRef,
}: {
  readonly graph: Graph;
  readonly mode: GraphMode;
  readonly focusId: string;
  readonly options: LayoutOptions;
  readonly cardRefs: RefObject<Map<string, HTMLDivElement>>;
  readonly stageRef: RefObject<HTMLDivElement | null>;
}) {
  const specs = useMemo(() => lineSpecs(graph, mode, focusId, options), [graph, mode, focusId, options]);
  const pathRefs = useRef(new Map<string, SVGPathElement>());

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const stage = stageRef.current;
      if (stage) {
        const stageRect = stage.getBoundingClientRect();
        for (const spec of specs) {
          const path = pathRefs.current.get(spec.id);
          const upper = cardRefs.current.get(spec.upperId);
          const lower = cardRefs.current.get(spec.lowerId);
          if (!path) continue;
          const d = upper && lower ? pathFor(spec, stageRect, upper.getBoundingClientRect(), lower.getBoundingClientRect()) : '';
          if (path.getAttribute('d') !== d) path.setAttribute('d', d);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [specs, cardRefs, stageRef]);

  return (
    <svg aria-hidden className="lines pointer-events-none absolute inset-0 z-[1] h-full w-full overflow-visible">
      <g key={`${mode}:${focusId}`}>
        {specs.map((spec) => (
          <path
            key={spec.id}
            className="line"
            ref={(el) => {
              if (el) pathRefs.current.set(spec.id, el);
              else pathRefs.current.delete(spec.id);
            }}
          />
        ))}
      </g>
    </svg>
  );
}
