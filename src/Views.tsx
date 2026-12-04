import { useEffect, useMemo, useRef } from 'react';
import { type Graph, matchesFilter, treeChildIds, treeRootIds } from './graph';
import { kindLabelColor, monogram, nodeAccent } from './visual';

function Monogram({ graph, id, size }: { graph: Graph; id: string; size: number }) {
  const node = graph.getNode(id);
  if (!node) return null;
  const a = nodeAccent(id, node.kind);
  return (
    <span
      className="grid shrink-0 place-items-center overflow-hidden rounded-full font-mono text-[10px] font-semibold"
      style={{ width: size, height: size, background: `oklch(${a.l} ${a.c} ${a.hue} / 0.22)`, color: 'var(--ink)' }}
    >
      {node.avatar ? <img src={node.avatar} alt="" className="h-full w-full object-cover" /> : monogram(node.name)}
    </span>
  );
}

type ViewProps = {
  readonly graph: Graph;
  readonly focusId: string;
  readonly onSelect: (id: string) => void;
};

/** Indented hierarchy listing. Rows nest by parentId, plus group members. */
export function TreeView({ graph, focusId, onSelect }: ViewProps) {
  const roots = useMemo(() => treeRootIds(graph), [graph]);
  const focusRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focusId]);

  const row = (id: string, depth: number, path: ReadonlySet<string>) => {
    const node = graph.getNode(id);
    if (!node) return null;
    const isFocus = id === focusId;
    // Membership can loop back to an ancestor; stop there.
    const children = treeChildIds(graph, id).filter((c) => !path.has(c));
    const childPath = new Set(path).add(id);
    return (
      <li key={id}>
        <button
          type="button"
          ref={isFocus ? focusRef : undefined}
          className="row flex w-full min-w-0 items-center gap-2 rounded-lg py-1 pr-2 text-left"
          style={{ paddingLeft: depth * 20 + 8, background: isFocus ? 'var(--surface-elev)' : undefined }}
          onClick={() => onSelect(id)}
        >
          <Monogram graph={graph} id={id} size={24} />
          <span className="min-w-0 truncate text-sm" style={{ fontWeight: isFocus ? 600 : 400 }}>
            {node.name}
          </span>
          <span className="font-mono text-[10px]" style={{ color: 'var(--ink-faint)' }}>
            {node.kind}
          </span>
        </button>
        {children.length > 0 ? <ul>{children.map((c) => row(c, depth + 1, childPath))}</ul> : null}
      </li>
    );
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-4 md:px-6">
      <ul className="flex w-full flex-col gap-0.5">{roots.map((id) => row(id, 0, new Set()))}</ul>
    </div>
  );
}

/** Flat, filtered, alphabetical list of every node. */
export function ListView({ graph, focusId, onSelect, filter }: ViewProps & { readonly filter: string }) {
  const ids = useMemo(
    () =>
      graph
        .listIds()
        .filter((id) => matchesFilter(graph, id, filter))
        .sort((a, b) => (graph.getNode(a)?.name ?? '').localeCompare(graph.getNode(b)?.name ?? '')),
    [graph, filter],
  );

  return (
    <div className="h-full overflow-y-auto px-4 py-4 md:px-8">
      <ul className="mx-auto flex max-w-3xl flex-col gap-2">
        {ids.length === 0 ? (
          <li className="px-3 py-8 text-center font-mono text-[11px]" style={{ color: 'var(--ink-faint)' }}>
            No matches.
          </li>
        ) : null}
        {ids.map((id) => {
          const node = graph.getNode(id)!;
          const isFocus = id === focusId;
          return (
            <li key={id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-[22px] border px-4 py-3 text-left"
                style={{
                  borderColor: isFocus ? 'var(--border-strong)' : 'var(--border-faint)',
                  background: isFocus ? 'var(--surface-elev)' : 'var(--surface)',
                }}
                onClick={() => onSelect(id)}
              >
                <Monogram graph={graph} id={id} size={40} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{node.name}</span>
                <span className="text-[11.5px] capitalize" style={{ color: kindLabelColor(node.kind) }}>
                  {node.kind}
                </span>
                <span className="font-mono text-[11px]" style={{ color: 'var(--ink-quiet)' }}>
                  {graph.getNetworkNeighbors(id).length} contacts
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
