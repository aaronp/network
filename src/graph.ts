// The data model behind the network and hierarchy views, and the pure queries over it.

export type NodeKind = 'person' | 'group' | 'device';

export type NetworkNode = {
  readonly id: string;
  readonly name: string;
  readonly kind: NodeKind;
  /** Hierarchy parent (e.g. a group a person delegates from). Children are derived from this. */
  readonly parentId?: string | null;
  /** Card background colour. */
  readonly color?: string;
  /** Avatar image URL. */
  readonly avatar?: string;
};

/** association: undirected link between two nodes. membership: group (from) → member (to). */
export type EdgeKind = 'association' | 'membership';

export type NetworkEdge = { readonly from: string; readonly to: string; readonly kind: EdgeKind };

export type NetworkData = {
  /** The node the views open on ("you"). */
  readonly rootId: string;
  readonly nodes: readonly NetworkNode[];
  readonly edges: readonly NetworkEdge[];
};

export type Graph = {
  readonly rootId: string;
  readonly getNode: (id: string) => NetworkNode | undefined;
  readonly getParentId: (id: string) => string | null;
  readonly getChildrenIds: (id: string) => readonly string[];
  readonly getOrderedSiblings: (id: string) => { readonly list: readonly string[]; readonly selfIdx: number };
  readonly getAssociations: (id: string) => readonly string[];
  readonly getMembers: (id: string) => readonly string[];
  readonly getNetworkNeighbors: (id: string) => readonly string[];
  readonly listIds: () => readonly string[];
};

function buildAdjacency(edges: readonly NetworkEdge[], kinds: ReadonlySet<EdgeKind>, directed = false) {
  const adjacency = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = adjacency.get(a) ?? [];
    // Association and membership to the same node are two edges; count the neighbour once.
    if (!list.includes(b)) list.push(b);
    adjacency.set(a, list);
  };
  for (const edge of edges) {
    if (!kinds.has(edge.kind)) continue;
    link(edge.from, edge.to);
    if (!directed) link(edge.to, edge.from);
  }
  return adjacency;
}

export function createGraph(data: NetworkData): Graph {
  const nodes = new Map(data.nodes.map((n) => [n.id, n]));
  const childrenByParent = new Map<string, string[]>();
  for (const node of data.nodes) {
    if (!node.parentId) continue;
    const list = childrenByParent.get(node.parentId) ?? [];
    list.push(node.id);
    childrenByParent.set(node.parentId, list);
  }
  const associations = buildAdjacency(data.edges, new Set(['association']));
  const members = buildAdjacency(data.edges, new Set(['membership']), true);
  const neighbors = buildAdjacency(data.edges, new Set(['association', 'membership']));
  const parentOf = (id: string) => nodes.get(id)?.parentId ?? null;

  return {
    rootId: data.rootId,
    getNode: (id) => nodes.get(id),
    getParentId: parentOf,
    getChildrenIds: (id) => childrenByParent.get(id) ?? [],
    getOrderedSiblings(id) {
      const parentId = parentOf(id);
      if (!parentId) return { list: [id], selfIdx: 0 };
      const list = childrenByParent.get(parentId) ?? [id];
      return { list, selfIdx: list.indexOf(id) };
    },
    getAssociations: (id) => associations.get(id) ?? [],
    getMembers: (id) => members.get(id) ?? [],
    getNetworkNeighbors: (id) => neighbors.get(id) ?? [],
    listIds: () => [...nodes.keys()],
  };
}

export function matchesFilter(graph: Graph, id: string, filter: string): boolean {
  const needle = filter.trim().toLowerCase();
  if (!needle) return true;
  return (graph.getNode(id)?.name ?? '').toLowerCase().includes(needle);
}

// ─── Focus view (hierarchy mode) ────────────────────────────────────────────

export type FocusChildRow = 'delegates' | 'members';

export type FocusView = {
  readonly focusId: string;
  readonly parentId: string | null;
  readonly siblingIds: readonly string[];
  readonly row: FocusChildRow;
  readonly delegateIds: readonly string[];
  readonly memberIds: readonly string[];
  readonly childIds: readonly string[];
};

function navigationGroupParent(graph: Graph, focusId: string, prevId: string | null): string | null {
  if (prevId === null) return null;
  // Groups show their stored parent only — a previous group must not sit in the parent slot.
  if (graph.getNode(focusId)?.kind === 'group') return null;
  if (graph.getNode(prevId)?.kind !== 'group') return null;
  if (!graph.getMembers(prevId).includes(focusId)) return null;
  return prevId;
}

/** Layout parent: a group you just came from wins for a member of that group; otherwise the stored parentId. */
export function resolveLayoutParentId(graph: Graph, focusId: string, prevId: string | null): string | null {
  return navigationGroupParent(graph, focusId, prevId) ?? graph.getParentId(focusId);
}

/** Next navigation `prev` after moving from `fromId` to `toId`. */
export function resolveNavigationPrev(graph: Graph, fromId: string, toId: string): string | null {
  // Selecting a group drops membership context so one group cannot stay parent of every card.
  if (graph.getNode(toId)?.kind === 'group') return null;
  if (graph.getNode(fromId)?.kind === 'group' && graph.getMembers(fromId).includes(toId)) return fromId;
  return null;
}

/** Breadcrumb path from root to focus, including a virtual group parent from `prev`. */
export function breadcrumbPath(graph: Graph, focusId: string, prevId: string | null): readonly string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let cur: string | null = resolveLayoutParentId(graph, focusId, prevId);
  path.push(focusId);
  seen.add(focusId);
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    path.unshift(cur);
    cur = graph.getParentId(cur);
  }
  return path;
}

export function memberRowIds(graph: Graph, focusId: string): readonly string[] {
  if (graph.getNode(focusId)?.kind !== 'group') return [];
  const parentId = graph.getParentId(focusId);
  return [...new Set(graph.getMembers(focusId))].filter((id) => id !== focusId && id !== parentId);
}

export function delegateRowIds(graph: Graph, focusId: string): readonly string[] {
  const parentId = graph.getParentId(focusId);
  return graph.getChildrenIds(focusId).filter((id) => id !== focusId && id !== parentId);
}

/** Which child row to show when only one side has nodes. */
export function effectiveFocusChildRow(graph: Graph, focusId: string, preferred: FocusChildRow): FocusChildRow {
  const delegates = delegateRowIds(graph, focusId).length;
  const members = memberRowIds(graph, focusId).length;
  if (delegates > 0 && members > 0) return preferred;
  if (delegates > 0) return 'delegates';
  if (members > 0) return 'members';
  return preferred;
}

/** Parent, siblings, and child row for one focus. Ids in the parent slot are not children. */
export function focusView(
  graph: Graph,
  focusId: string,
  input: { readonly navigationPrevId?: string | null; readonly preferredRow?: FocusChildRow } = {},
): FocusView {
  const navigationPrevId = input.navigationPrevId ?? null;
  const parentId = resolveLayoutParentId(graph, focusId, navigationPrevId);
  const delegateIds = delegateRowIds(graph, focusId);
  const memberIds = memberRowIds(graph, focusId);
  const row = effectiveFocusChildRow(graph, focusId, input.preferredRow ?? 'delegates');
  const active = row === 'members' ? memberIds : delegateIds;
  const childIds = active.filter((id) => id !== focusId && id !== parentId);
  const navParent = navigationGroupParent(graph, focusId, navigationPrevId);
  const siblingIds =
    navParent !== null && parentId === navParent
      ? memberRowIds(graph, navParent).filter((id) => id !== focusId)
      : graph
          .getOrderedSiblings(focusId)
          .list.filter((id) => id !== focusId && id !== parentId && !childIds.includes(id));
  return { focusId, parentId, siblingIds, row, delegateIds, memberIds, childIds };
}

// ─── Tree view ──────────────────────────────────────────────────────────────

function isMembershipOnly(graph: Graph, id: string): boolean {
  if (graph.getParentId(id) !== null) return false;
  return graph.listIds().some((gid) => graph.getNode(gid)?.kind === 'group' && graph.getMembers(gid).includes(id));
}

/** Delegate children (parentId) plus group members not already listed as delegates. */
export function treeChildIds(graph: Graph, id: string): readonly string[] {
  const delegates = graph.getChildrenIds(id);
  if (graph.getNode(id)?.kind !== 'group') return delegates;
  const set = new Set(delegates);
  return [...delegates, ...graph.getMembers(id).filter((m) => !set.has(m))];
}

const byName = (graph: Graph) => (a: string, b: string) =>
  (graph.getNode(a)?.name ?? a).localeCompare(graph.getNode(b)?.name ?? b);

/** Top-level tree rows: root first, then other parentless nodes, then anything not reachable from those. */
export function treeRootIds(graph: Graph): readonly string[] {
  const roots = graph
    .listIds()
    .filter((id) => id === graph.rootId || (graph.getParentId(id) === null && !isMembershipOnly(graph, id)))
    .sort((a, b) => (a === graph.rootId ? -1 : b === graph.rootId ? 1 : byName(graph)(a, b)));

  const placed = new Set<string>();
  const visit = (id: string): void => {
    if (placed.has(id)) return;
    placed.add(id);
    for (const child of treeChildIds(graph, id)) visit(child);
  };
  for (const id of roots) visit(id);

  const unplaced = graph
    .listIds()
    .filter((id) => !placed.has(id))
    .sort(byName(graph));
  return [...roots, ...unplaced];
}
