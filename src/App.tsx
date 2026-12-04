import { useEffect, useMemo, useState } from 'react';
import data from './data.json';
import {
  breadcrumbPath,
  createGraph,
  type FocusChildRow,
  focusView,
  type Graph,
  matchesFilter,
  memberRowIds,
  type NetworkData,
  resolveNavigationPrev,
} from './graph';
import { type ArrowKey, type LayoutOptions, networkArrowTargetIndex } from './layout';
import { Stage } from './Stage';
import { ListView, TreeView } from './Views';
import { monogram, nodeAccent } from './visual';

type View = 'network' | 'list' | 'hierarchy' | 'tree';

const VIEWS: readonly { readonly view: View; readonly label: string }[] = [
  { view: 'network', label: 'Network' },
  { view: 'list', label: 'List' },
  { view: 'hierarchy', label: 'Hierarchy' },
  { view: 'tree', label: 'Tree' },
];

export function App() {
  const graph = useMemo(() => createGraph(data as NetworkData), []);
  const [view, setView] = useState<View>('network');
  const [focusId, setFocusId] = useState(graph.rootId);
  const [prevId, setPrevId] = useState<string | null>(null);
  const [focusChildRow, setFocusChildRow] = useState<FocusChildRow>('delegates');
  const [filter, setFilter] = useState('');

  const select = (id: string, prev: string | null = resolveNavigationPrev(graph, focusId, id)) => {
    if (!graph.getNode(id)) return;
    setPrevId(prev);
    setFocusId(id);
    setFocusChildRow(focusView(graph, id).row);
  };

  const options: LayoutOptions = useMemo(
    () => ({ filter, focusChildRow, navigationPrevId: prevId }),
    [filter, focusChildRow, prevId],
  );

  useArrowKeys(graph, view, focusId, options, select);

  const stageMode = view === 'network' ? 'network' : 'hierarchy';

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      <Sidebar graph={graph} focusId={focusId} filter={filter} onFilter={setFilter} onSelect={(id) => select(id)} />
      <div className="main flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="subheader flex shrink-0 items-center justify-between gap-4 border-b px-4 py-2">
          {view === 'hierarchy' || view === 'tree' ? (
            <Breadcrumb graph={graph} focusId={focusId} prevId={prevId} onSelect={(id) => select(id)} />
          ) : (
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-base font-semibold">{graph.getNode(focusId)?.name}</span>
              <span className="font-mono text-[11px]" style={{ color: 'var(--ink-quiet)' }}>
                {graph.getNetworkNeighbors(focusId).length} contacts
              </span>
            </div>
          )}
          <div className="seg" role="tablist" aria-label="View">
            {VIEWS.map((v) => (
              <button
                key={v.view}
                type="button"
                role="tab"
                aria-selected={view === v.view}
                data-active={view === v.view}
                className="seg-btn"
                onClick={() => setView(v.view)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </header>
        <main className="stage relative min-h-0 flex-1">
          {view === 'list' ? (
            <ListView graph={graph} focusId={focusId} filter={filter} onSelect={(id) => select(id)} />
          ) : view === 'tree' ? (
            <TreeView
              graph={graph}
              focusId={focusId}
              onSelect={(id) => {
                select(id);
                setView('hierarchy');
              }}
            />
          ) : (
            <Stage
              graph={graph}
              mode={stageMode}
              focusId={focusId}
              options={options}
              onSelect={(id) => select(id)}
              onFocusChildRowChange={setFocusChildRow}
            />
          )}
        </main>
      </div>
    </div>
  );
}

/** Arrow keys: hierarchy moves parent/child/sibling; network jumps to the ring contact in that direction. */
function useArrowKeys(
  graph: Graph,
  view: View,
  focusId: string,
  options: LayoutOptions,
  select: (id: string, prev?: string | null) => void,
) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const key = e.key as ArrowKey;
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) return;

      if (view === 'hierarchy') {
        e.preventDefault();
        const fv = focusView(graph, focusId, {
          navigationPrevId: options.navigationPrevId,
          preferredRow: options.focusChildRow,
        });
        if (key === 'ArrowUp' && fv.parentId) select(fv.parentId);
        if (key === 'ArrowDown' && fv.childIds[0]) select(fv.childIds[0]);
        if (key === 'ArrowLeft' || key === 'ArrowRight') {
          const viaGroup = fv.parentId !== null && fv.parentId === options.navigationPrevId;
          const ordered = viaGroup ? memberRowIds(graph, fv.parentId!) : graph.getOrderedSiblings(focusId).list;
          const visible = ordered.filter((id) => id === focusId || fv.siblingIds.includes(id));
          const next = visible[visible.indexOf(focusId) + (key === 'ArrowLeft' ? -1 : 1)];
          if (next) select(next, viaGroup ? fv.parentId : undefined);
        }
        return;
      }

      if (view !== 'network') return;
      const visible = graph.getNetworkNeighbors(focusId).filter((id) => matchesFilter(graph, id, options.filter));
      const idx = networkArrowTargetIndex(visible.length, key);
      if (idx === null) return;
      e.preventDefault();
      select(visible[idx]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
}

function Breadcrumb({
  graph,
  focusId,
  prevId,
  onSelect,
}: {
  graph: Graph;
  focusId: string;
  prevId: string | null;
  onSelect: (id: string) => void;
}) {
  const path = breadcrumbPath(graph, focusId, prevId);
  return (
    <nav aria-label="Path" className="flex min-w-0 flex-wrap items-baseline gap-1.5" style={{ color: 'var(--ink-quiet)' }}>
      {path.map((id, i) =>
        i === path.length - 1 ? (
          <span key={id} className="text-base font-semibold" style={{ color: 'var(--ink)' }}>
            {graph.getNode(id)?.name}
          </span>
        ) : (
          <span key={id} className="inline-flex items-baseline gap-1.5">
            <button type="button" className="row rounded-md px-1.5 py-0.5 font-mono text-[11px]" onClick={() => onSelect(id)}>
              {graph.getNode(id)?.name}
            </button>
            <span aria-hidden className="font-mono text-[11px]">
              ›
            </span>
          </span>
        ),
      )}
    </nav>
  );
}

function Sidebar({
  graph,
  focusId,
  filter,
  onFilter,
  onSelect,
}: {
  graph: Graph;
  focusId: string;
  filter: string;
  onFilter: (value: string) => void;
  onSelect: (id: string) => void;
}) {
  const ids = useMemo(
    () => [...graph.listIds()].sort((a, b) => (graph.getNode(a)?.name ?? '').localeCompare(graph.getNode(b)?.name ?? '')),
    [graph],
  );
  return (
    <aside className="sidebar hidden min-h-0 flex-col md:flex">
      <div className="p-3">
        <input
          type="search"
          value={filter}
          onChange={(e) => onFilter(e.target.value)}
          placeholder="Filter by name…"
          className="w-full rounded-lg border px-3 py-1.5 text-sm outline-none"
          style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
        />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {ids
          .filter((id) => matchesFilter(graph, id, filter))
          .map((id) => {
            const node = graph.getNode(id)!;
            const a = nodeAccent(id, node.kind);
            return (
              <li key={id}>
                <button
                  type="button"
                  className="row flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left"
                  data-active={id === focusId}
                  onClick={() => onSelect(id)}
                >
                  <span
                    className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full font-mono text-[10px] font-semibold"
                    style={{ background: `oklch(${a.l} ${a.c} ${a.hue} / 0.22)` }}
                  >
                    {node.avatar ? <img src={node.avatar} alt="" className="h-full w-full object-cover" /> : monogram(node.name)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm">{node.name}</span>
                  <span className="font-mono text-[10px]" style={{ color: 'var(--ink-faint)' }}>
                    {graph.getNetworkNeighbors(id).length}
                  </span>
                </button>
              </li>
            );
          })}
      </ul>
    </aside>
  );
}
