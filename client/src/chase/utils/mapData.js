// Single source of truth: imports the exact Phase 1 Ahmedabad map dataset.
import version from '../../../../server/chase/map/version.json';
import regions from '../../../../server/chase/map/regions.json';
import nodes from '../../../../server/chase/map/nodes.json';
import edges from '../../../../server/chase/map/edges.json';

export const MAP_VERSION = version;
export const MAP_REGIONS = regions;
export const MAP_NODES = nodes;
export const MAP_EDGES = edges;

export const NODE_BY_ID = new Map(nodes.map(n => [n.id, n]));
export const REGION_BY_ID = new Map(regions.map(r => [r.id, r]));

export const ADJACENCY = (() => {
  const adj = new Map(nodes.map(n => [n.id, []]));
  for (const e of edges) {
    adj.get(e.from)?.push({ edgeId: e.id, to: e.to, transports: e.transports, basis: e.basis });
    adj.get(e.to)?.push({ edgeId: e.id, to: e.from, transports: e.transports, basis: e.basis });
  }
  return adj;
})();

/**
 * Display-only helper to highlight reachable edges for the viewer's own authorized node.
 * Server remains 100% authoritative and validates every move independently.
 */
export function getDisplayReachableOptions(self) {
  if (!self?.nodeId || !self?.tickets) return new Map();
  const options = new Map(); // toNodeId -> Set<transport>
  const edgesHere = ADJACENCY.get(self.nodeId) || [];
  const hasBlack = self.role === 'fugitive' && (self.tickets.black || 0) > 0;
  for (const edge of edgesHere) {
    for (const t of edge.transports) {
      if ((self.tickets[t] || 0) > 0 || hasBlack) {
        if (!options.has(edge.to)) options.set(edge.to, new Set());
        options.get(edge.to).add(t);
      }
    }
  }
  return options;
}

export function getEdgePrimaryTransport(transports = []) {
  if (transports.includes('metro')) return 'metro';
  if (transports.includes('bus')) return 'bus';
  return 'walk';
}
