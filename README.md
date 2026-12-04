# network

[Network and hierarchy views of people, groups and devices.](https://aaronp.github.io/network/)

```
make dev    # serve on http://localhost:5173
make test
make build  # → dist/
```

Data lives in `src/data.json` (shape: `NetworkData` in `src/graph.ts`):

- `nodes`: `{ id, name, kind: person|group|device, parentId?, color?, avatar? }`. `parentId` builds the hierarchy.
- `edges`: `{ from, to, kind }`. `association` links two nodes; `membership` is group → member.

Views: **Network** (focus with neighbours ringed around it), **List**, **Hierarchy** (parent / siblings / delegates or members), **Tree**. Arrow keys navigate.

Pushing to `main` deploys to GitHub Pages (`.github/workflows/pages.yml`). Turn it on once with Settings → Pages → Source: GitHub Actions.
