import type { NodeKind } from './graph';

const KIND_HUES: Record<NodeKind, number> = { person: 28, device: 162, group: 305 };

const KIND_LABEL_COLORS: Record<NodeKind, string> = { person: '#6B5EAB', group: '#4A6CA4', device: '#977230' };

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/** Stable per-node accent: hue by kind, jittered by id. */
export function nodeAccent(id: string, kind: NodeKind): { hue: number; c: number; l: number } {
  return { hue: KIND_HUES[kind] + (hashString(id) % 18) - 9, c: 0.07, l: 0.62 };
}

export function kindLabelColor(kind: NodeKind): string {
  return KIND_LABEL_COLORS[kind];
}

export function monogram(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N}\s@.-]/gu, ' ')
    .split(/[\s@.-]+/)
    .filter(Boolean);
  if (parts.length === 0) return '·';
  if (parts.length === 1) return (parts[0][0] + (parts[0][1] ?? '')).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function plural(n: number, word: string): string {
  return `${n} ${n === 1 ? word : `${word}s`}`;
}
