import { NODE_BY_ID, REGION_BY_ID } from './mapData.js';

export function nodeName(nodeId) {
  return NODE_BY_ID.get(nodeId)?.name || nodeId || 'Unknown';
}

export function regionName(regionId) {
  return REGION_BY_ID.get(regionId)?.name || regionId || '';
}

export function transportLabel(transport) {
  if (transport === 'metro') return 'Metro';
  if (transport === 'bus') return 'Bus';
  if (transport === 'walk') return 'Walk';
  if (transport === 'black') return 'Black Ticket (Hidden)';
  if (transport === 'start') return 'Starting Reveal';
  return String(transport || 'Unknown');
}

export function transportColor(transport) {
  if (transport === 'metro') return '#0d9488';
  if (transport === 'bus') return '#ea580c';
  if (transport === 'walk') return '#475569';
  return '#14213d';
}

export function makeActionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `act-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function cleanCodeInput(raw) {
  return String(raw || '').replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase();
}
