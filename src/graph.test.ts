import { expect, test } from 'bun:test';
import { breadcrumbPath, createGraph, focusView, resolveNavigationPrev, treeRootIds } from './graph';
import { computeNetworkLayout } from './layout';

// setup: a person who owns a group, with members, a delegate device and a loose contact
const graph = createGraph({
  rootId: 'me',
  nodes: [
    { id: 'me', name: 'Me', kind: 'person' },
    { id: 'phone', name: 'Phone', kind: 'device', parentId: 'me' },
    { id: 'team', name: 'Team', kind: 'group', parentId: 'me' },
    { id: 'ann', name: 'Ann', kind: 'person' },
    { id: 'bob', name: 'Bob', kind: 'person' },
    { id: 'zed', name: 'Zed', kind: 'person' },
  ],
  edges: [
    { from: 'team', to: 'ann', kind: 'membership' },
    { from: 'team', to: 'bob', kind: 'membership' },
    { from: 'me', to: 'ann', kind: 'association' },
    { from: 'me', to: 'ann', kind: 'membership' }, // duplicate neighbour, must count once
  ],
});

test('network neighbours are undirected and de-duplicated', () => {
  expect(graph.getNetworkNeighbors('me')).toEqual(['ann']);
  expect(graph.getNetworkNeighbors('ann')).toEqual(['team', 'me']);
});

test('focus view: delegates by default, members for a group', () => {
  // call out our method under test
  const me = focusView(graph, 'me');
  const team = focusView(graph, 'team');

  // me: delegates are phone + team; team: members row, parent is me, sibling is phone
  expect(me.childIds).toEqual(['phone', 'team']);
  expect(team.row).toBe('members');
  expect(team.childIds).toEqual(['ann', 'bob']);
  expect(team.parentId).toBe('me');
  expect(team.siblingIds).toEqual(['phone']);
});

test('navigating into a group member keeps the group as parent and in the breadcrumb', () => {
  // call out our method under test
  const prev = resolveNavigationPrev(graph, 'team', 'bob');
  const view = focusView(graph, 'bob', { navigationPrevId: prev });

  // bob has no stored parent; the group we came from sits in the parent slot, ann beside him
  expect(prev).toBe('team');
  expect(view.parentId).toBe('team');
  expect(view.siblingIds).toEqual(['ann']);
  expect(breadcrumbPath(graph, 'bob', prev)).toEqual(['me', 'team', 'bob']);
});

test('tree roots: root first, membership-only nodes nest, loose nodes last', () => {
  // ann and bob are members of team so they nest; zed is unplaced
  expect(treeRootIds(graph)).toEqual(['me', 'zed']);
});

test('network layout rings visible neighbours and collapses filtered ones', () => {
  // call out our method under test
  const { nodes } = computeNetworkLayout(graph, 'team', { width: 1200, height: 800 }, {
    filter: 'bo',
    focusChildRow: 'delegates',
    navigationPrevId: null,
  });

  // focus centred; bob visible on the ring; ann hidden at the centre
  const byId = new Map(nodes.map((n) => [n.id, n]));
  expect(byId.get('team')?.role).toBe('focus');
  expect(byId.get('bob')?.hidden).toBeUndefined();
  expect(byId.get('ann')).toMatchObject({ hidden: true, opacity: 0, cx: 600, cy: 400 });
});
