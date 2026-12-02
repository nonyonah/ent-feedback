export interface PulseClusterItem {
  id: string;
  category?: string | null;
  tags?: string[];
  lensFingerprints?: string[];
  duplicateIds?: string[];
}

export interface PulseCluster {
  id: string;
  memberIds: string[];
}

export function clusterPulse(items: PulseClusterItem[], previous: PulseCluster[] = []): PulseCluster[] {
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  if (new Set(sorted.map(item => item.id)).size !== sorted.length) throw new Error('Duplicate item id');
  const parents = sorted.map((_, index) => index);
  const root = (index: number): number => parents[index] === index ? index : (parents[index] = root(parents[index]));
  const normalize = (value: string) => value.trim().toLowerCase();
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i], b = sorted[j];
      const sharedLens = a.lensFingerprints?.some(value => value && b.lensFingerprints?.includes(value));
      const sharedTags = a.tags?.some(value => normalize(value) && b.tags?.some(tag => normalize(tag) === normalize(value)));
      const category = a.category && b.category && normalize(a.category) === normalize(b.category);
      const duplicate = a.duplicateIds?.includes(b.id) || b.duplicateIds?.includes(a.id);
      if (sharedLens || duplicate || (category && sharedTags)) parents[root(j)] = root(i);
    }
  }
  const groups = new Map<number, string[]>();
  sorted.forEach((item, index) => groups.set(root(index), [...(groups.get(root(index)) ?? []), item.id]));
  const members = [...groups.values()];
  const matches = members.flatMap((memberIds, index) => previous.map(old => ({index, id: old.id, overlap: old.memberIds.filter(id => memberIds.includes(id)).length})))
    .filter(match => match.overlap > 0).sort((a, b) => b.overlap - a.overlap || a.id.localeCompare(b.id) || a.index - b.index);
  const assigned = new Map<number, string>();
  const used = new Set<string>();
  for (const match of matches) {
    if (!assigned.has(match.index) && !used.has(match.id)) {
      assigned.set(match.index, match.id);
      used.add(match.id);
    }
  }
  return members.map((memberIds, index) => {
    let id = assigned.get(index) ?? `pulse:${encodeURIComponent(memberIds[0])}`;
    if (!assigned.has(index)) {
      while (used.has(id)) id += ':new';
      used.add(id);
    }
    return {id, memberIds};
  });
}
