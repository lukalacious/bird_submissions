/**
 * The data behind Sightings → Species → Graph: one node per species, which
 * grows each time another player logs it. Pure, so the counting is tested.
 */

export interface GraphSighting {
  userId: string;
  playerName: string;
  /** null for unlisted (custom) birds */
  speciesId: string | null;
  name: string;
  family: string | null;
  /** ISO timestamp of when it was added */
  at: string;
}

export interface GraphNode {
  key: string;
  name: string;
  family: string | null;
  /** when each player first logged it (ms), oldest first: the node's size at time t is how many are ≤ t */
  times: number[];
  /** the players, in the same order as `times` */
  observers: string[];
}

export interface SpeciesGraph {
  nodes: GraphNode[];
  /** first and last sighting in the period (ms) */
  start: number;
  end: number;
  /** species in the period, before the cap */
  totalSpecies: number;
}

/** The graph shows the most-seen species; a phone can't lay out (or read) a thousand dots. */
export const GRAPH_LIMIT = 120;

export function buildGraph(input: GraphSighting[], limit = GRAPH_LIMIT): SpeciesGraph {
  const sightings = [...input].sort((a, b) => a.at.localeCompare(b.at));
  const byKey = new Map<string, { node: GraphNode; seenBy: Set<string>; names: Map<string, number> }>();
  for (const s of sightings) {
    const key = s.speciesId ?? `custom:${s.name.trim().toLowerCase()}`;
    let entry = byKey.get(key);
    if (!entry) byKey.set(key, (entry = { node: { key, name: s.name, family: s.family, times: [], observers: [] }, seenBy: new Set(), names: new Map() }));
    entry.names.set(s.name, (entry.names.get(s.name) ?? 0) + 1);
    if (entry.seenBy.has(s.userId)) continue;
    entry.seenBy.add(s.userId);
    entry.node.times.push(Date.parse(s.at));
    entry.node.observers.push(s.playerName);
  }
  const nodes = [...byKey.values()]
    .map(({ node, names }) => ({
      ...node,
      // regions name the same species differently: show the name most players used
      name: [...names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
    }))
    .sort((a, b) => b.times.length - a.times.length || a.name.localeCompare(b.name));
  return {
    nodes: nodes.slice(0, limit),
    start: sightings.length ? Date.parse(sightings[0].at) : 0,
    end: sightings.length ? Date.parse(sightings.at(-1)!.at) : 0,
    totalSpecies: nodes.length,
  };
}

/** How many players had logged the species by time `t`. */
export function sizeAt(node: GraphNode, t: number): number {
  let n = 0;
  while (n < node.times.length && node.times[n] <= t) n++;
  return n;
}

/** Players who logged it in the `windowMs` up to `t`: what makes a node "growing now". */
export function growthAt(node: GraphNode, t: number, windowMs: number): number {
  return node.times.filter((x) => x <= t && x > t - windowMs).length;
}

/** The biggest species at time `t`, biggest first; ties go to whichever got there first. */
export function biggestAt(nodes: GraphNode[], t: number, show = 5): { node: GraphNode; size: number }[] {
  return nodes
    .map((node) => ({ node, size: sizeAt(node, t) }))
    .filter((x) => x.size > 0)
    .sort((a, b) => b.size - a.size || a.node.times[a.size - 1] - b.node.times[b.size - 1] || a.node.name.localeCompare(b.node.name))
    .slice(0, show);
}
