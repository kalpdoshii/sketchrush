import { readFileSync } from 'fs';
import { join } from 'path';
import { CHASE_EDGE_BASES, CHASE_TRANSPORT_SET } from './config.js';
import { ChaseError } from './errors.js';

const MAP_DIR = join(import.meta.dirname, 'map');

function isValidCoord(pt, bounds) {
  return (
    pt &&
    typeof pt === 'object' &&
    typeof pt.x === 'number' &&
    typeof pt.y === 'number' &&
    Number.isFinite(pt.x) &&
    Number.isFinite(pt.y) &&
    pt.x >= bounds.minX &&
    pt.x <= bounds.maxX &&
    pt.y >= bounds.minY &&
    pt.y <= bounds.maxY
  );
}

export function validateMapDataset({ version, regions, nodes, edges }) {
  if (!version || typeof version.version !== 'string' || !version.version.trim()) {
    throw new ChaseError('MAP_INVALID', 'Missing or invalid map version.');
  }
  const boardBounds = version.coordinateSystem?.board || { minX: 0, maxX: 1000, minY: 0, maxY: 700 };
  const geoBounds = version.coordinateSystem?.geo || { minX: 0, maxX: 1000, minY: 0, maxY: 700 };

  if (!Array.isArray(regions) || regions.length === 0) {
    throw new ChaseError('MAP_INVALID', 'Regions list must be a non-empty array.');
  }
  const regionIds = new Set();
  for (const r of regions) {
    if (!r?.id || typeof r.id !== 'string' || regionIds.has(r.id)) {
      throw new ChaseError('MAP_INVALID', `Duplicate or invalid region id: ${r?.id}`);
    }
    regionIds.add(r.id);
  }

  if (!Array.isArray(nodes) || nodes.length === 0) {
    throw new ChaseError('MAP_INVALID', 'Nodes list must be a non-empty array.');
  }
  const nodeMap = new Map();
  for (const n of nodes) {
    if (!n?.id || typeof n.id !== 'string' || nodeMap.has(n.id)) {
      throw new ChaseError('MAP_INVALID', `Duplicate or invalid node id: ${n?.id}`);
    }
    if (!n.name || typeof n.name !== 'string') {
      throw new ChaseError('MAP_INVALID', `Node ${n.id} missing display name.`);
    }
    if (!regionIds.has(n.region)) {
      throw new ChaseError('MAP_INVALID', `Node ${n.id} references unknown region: ${n.region}`);
    }
    if (!isValidCoord(n.board, boardBounds)) {
      throw new ChaseError('MAP_INVALID', `Node ${n.id} has invalid board coordinates.`);
    }
    if (!isValidCoord(n.geo, geoBounds)) {
      throw new ChaseError('MAP_INVALID', `Node ${n.id} has invalid geo coordinates.`);
    }
    nodeMap.set(n.id, n);
  }

  if (!Array.isArray(edges) || edges.length === 0) {
    throw new ChaseError('MAP_INVALID', 'Edges list must be a non-empty array.');
  }
  const edgeIds = new Set();
  const adjacency = new Map([...nodeMap.keys()].map(id => [id, []]));

  for (const e of edges) {
    if (!e?.id || typeof e.id !== 'string' || edgeIds.has(e.id)) {
      throw new ChaseError('MAP_INVALID', `Duplicate or invalid edge id: ${e?.id}`);
    }
    edgeIds.add(e.id);
    if (!nodeMap.has(e.from) || !nodeMap.has(e.to)) {
      throw new ChaseError('MAP_INVALID', `Edge ${e.id} references missing endpoint (${e.from} -> ${e.to}).`);
    }
    if (e.from === e.to) {
      throw new ChaseError('MAP_INVALID', `Edge ${e.id} is a self-loop on ${e.from}.`);
    }
    if (!Array.isArray(e.transports) || e.transports.length === 0 || !e.transports.every(t => CHASE_TRANSPORT_SET.has(t))) {
      throw new ChaseError('MAP_INVALID', `Edge ${e.id} has invalid transports.`);
    }
    if (!CHASE_EDGE_BASES.has(e.basis)) {
      throw new ChaseError('MAP_INVALID', `Edge ${e.id} has invalid evidence basis: ${e.basis}`);
    }
    adjacency.get(e.from).push({ edgeId: e.id, to: e.to, transports: [...e.transports], basis: e.basis });
    adjacency.get(e.to).push({ edgeId: e.id, to: e.from, transports: [...e.transports], basis: e.basis });
  }

  // Every node must have at least one legal exit
  for (const [id, list] of adjacency) {
    if (list.length === 0) {
      throw new ChaseError('MAP_INVALID', `Node ${id} has no legal exits.`);
    }
  }

  // Graph connectivity check (BFS from first node)
  const startId = nodes[0].id;
  const visited = new Set([startId]);
  const queue = [startId];
  while (queue.length) {
    const cur = queue.shift();
    for (const edge of adjacency.get(cur)) {
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  if (visited.size !== nodeMap.size) {
    const missing = [...nodeMap.keys()].filter(id => !visited.has(id));
    throw new ChaseError('MAP_INVALID', `Map graph is disconnected; unreachable nodes: ${missing.join(', ')}`);
  }

  const escapeNodeIds = new Set(nodes.filter(n => n.escape === true).map(n => n.id));

  return {
    version,
    regions,
    nodes,
    edges,
    nodeMap,
    adjacency,
    escapeNodeIds,
  };
}

let cachedMap = null;

export function loadChaseMap({ forceReload = false } = {}) {
  if (cachedMap && !forceReload) return cachedMap;
  const readJson = name => JSON.parse(readFileSync(join(MAP_DIR, name), 'utf8'));
  const dataset = {
    version: readJson('version.json'),
    regions: readJson('regions.json'),
    nodes: readJson('nodes.json'),
    edges: readJson('edges.json'),
  };
  cachedMap = validateMapDataset(dataset);
  return cachedMap;
}
