import { useMemo, useRef, useState } from 'react';
import { Compass, Layers, Minus, Plus, RotateCcw } from 'lucide-react';
import { MAP_EDGES, MAP_NODES, MAP_REGIONS, REGION_BY_ID, getEdgePrimaryTransport } from '../utils/mapData.js';
import { transportColor } from '../utils/chaseFormatters.js';

const VIEW_W = 1000;
const VIEW_H = 700;

export default function AhmedabadMap({
  state,
  mapMode = 'board',
  onMapModeChange,
  selectedNodeId,
  onSelectNode,
  reachableOptions = new Map(),
}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);

  const detectivesByNode = useMemo(() => {
    const map = new Map();
    for (const d of state?.detectives || []) {
      const list = map.get(d.nodeId) || [];
      list.push(d);
      map.set(d.nodeId, list);
    }
    return map;
  }, [state?.detectives]);

  const fugitiveNodeId = state?.viewerRole === 'fugitive' ? state?.self?.nodeId : null;
  const revealNodeId = state?.lastRevealedFugitive?.nodeId || null;
  const myNodeId = state?.self?.nodeId || null;
  const showEscapeHighlight = state?.round >= state?.escapeUnlockRound;
  const postGameRoute = state?.phase === 'ENDED' ? state?.result?.fugitiveRoute || [] : [];
  const blockedEdgeIds = useMemo(
    () => new Set((state?.activeRoadblocks || []).map(rb => rb.edgeId)),
    [state?.activeRoadblocks]
  );
  const sightingNodeId = state?.reportedSighting?.nodeId || null;

  const getCoord = node => (mapMode === 'geo' ? node.geo : node.board);

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const onPointerDown = e => {
    if (e.target.closest('[data-node-id]')) return;
    dragRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };
  const onPointerMove = e => {
    if (!dragRef.current) return;
    setPan({ x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y });
  };
  const onPointerUp = () => { dragRef.current = null; };

  const nodeById = useMemo(() => new Map(MAP_NODES.map(n => [n.id, n])), []);

  return (
    <div className="ci-card min-w-0 w-full overflow-hidden flex flex-col">
      {/* Map toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-3 py-2 border-b border-[#d8ccb8] bg-[#efe6d5]/70 text-xs">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-white/80 p-0.5 border border-[#d8ccb8] max-w-full">
          <button
            type="button"
            onClick={() => onMapModeChange?.('board')}
            aria-pressed={mapMode === 'board'}
            className={`inline-flex items-center gap-1 rounded-lg px-2 sm:px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-xs font-extrabold whitespace-nowrap transition ${
              mapMode === 'board' ? 'bg-[#14213d] text-white' : 'text-[#4b5568] hover:text-[#14213d]'
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Illustrated Board
          </button>
          <button
            type="button"
            onClick={() => onMapModeChange?.('geo')}
            aria-pressed={mapMode === 'geo'}
            className={`inline-flex items-center gap-1 rounded-lg px-2 sm:px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-xs font-extrabold whitespace-nowrap transition ${
              mapMode === 'geo' ? 'bg-[#14213d] text-white' : 'text-[#4b5568] hover:text-[#14213d]'
            }`}
          >
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> City Layout
          </button>
        </div>
        <div className="flex items-center gap-1.5 max-w-full">
          <button type="button" onClick={() => setZoom(z => Math.max(0.8, Number((z - 0.2).toFixed(2))))}
            aria-label="Zoom out" className="ci-btn-outline ci-touch-btn inline-flex items-center justify-center p-0"><Minus className="h-4 w-4" aria-hidden="true" /></button>
          <span className="w-10 text-center font-extrabold tabular-nums">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => setZoom(z => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
            aria-label="Zoom in" className="ci-btn-outline ci-touch-btn inline-flex items-center justify-center p-0"><Plus className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" onClick={resetView}
            aria-label="Reset map view" className="ci-btn-outline ci-touch-btn inline-flex items-center justify-center p-0"><RotateCcw className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      </div>

      {/* Interactive SVG viewport */}
      <div
        className="relative overflow-hidden touch-none select-none bg-[#faf5ea] aspect-[10/7] min-h-[280px] sm:min-h-[380px] cursor-grab active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="w-full h-full block"
          role="img"
          aria-label={`Interactive Ahmedabad map (${mapMode === 'geo' ? 'approximate city layout' : 'illustrated board mode'})`}
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: 'center' }}
        >
          {/* Subtle grid for City Layout mode */}
          {mapMode === 'geo' && (
            <g opacity="0.22" stroke="#94a3b8" strokeWidth="1">
              {[100, 200, 300, 400, 500, 600, 700, 800, 900].map(x => <line key={`vx-${x}`} x1={x} y1="0" x2={x} y2={VIEW_H} />)}
              {[100, 200, 300, 400, 500, 600].map(y => <line key={`hy-${y}`} x1="0" y1={y} x2={VIEW_W} y2={y} />)}
            </g>
          )}

          {/* Sabarmati River visual */}
          <path
            d="M 520 -10 C 510 120, 475 210, 488 310 C 502 410, 515 510, 492 710"
            fill="none"
            stroke={mapMode === 'geo' ? '#7dd3fc' : '#bae6fd'}
            strokeWidth={mapMode === 'geo' ? '34' : '28'}
            strokeLinecap="round"
            opacity="0.85"
          />
          <text x="502" y="545" fill="#0369a1" fontSize="11" fontWeight="800" transform="rotate(-84 502 545)" opacity="0.75">
            Sabarmati River
          </text>

          {/* District ambient labels */}
          {MAP_REGIONS.map(r => {
            const pt = mapMode === 'geo' ? r.label.geo : r.label.board;
            return (
              <text
                key={r.id}
                x={pt.x}
                y={pt.y - 36}
                textAnchor="middle"
                fill={r.color}
                fontSize={mapMode === 'board' ? '13' : '11'}
                fontWeight="800"
                opacity={mapMode === 'board' ? '0.45' : '0.6'}
              >
                {r.name.toUpperCase()}
              </text>
            );
          })}

          {/* Edges */}
          {MAP_EDGES.map(e => {
            const a = nodeById.get(e.from);
            const b = nodeById.get(e.to);
            if (!a || !b) return null;
            const pa = getCoord(a);
            const pb = getCoord(b);
            const primary = getEdgePrimaryTransport(e.transports);
            const isBlocked = blockedEdgeIds.has(e.id);
            const isReachableEdge =
              !isBlocked && (
                (e.from === myNodeId && reachableOptions.has(e.to)) ||
                (e.to === myNodeId && reachableOptions.has(e.from))
              );
            return (
              <line
                key={e.id}
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                stroke={isBlocked ? '#be123c' : isReachableEdge ? '#ea580c' : transportColor(primary)}
                strokeWidth={isBlocked ? 5.5 : isReachableEdge ? 5 : primary === 'metro' ? 4 : primary === 'bus' ? 2.6 : 1.7}
                strokeDasharray={isBlocked ? '3 5' : primary === 'walk' && !isReachableEdge ? '5 4' : undefined}
                strokeLinecap="round"
                opacity={isBlocked ? 0.9 : isReachableEdge ? 0.95 : mapMode === 'board' ? 0.62 : 0.5}
              />
            );
          })}

          {/* Post-game Fugitive Route Reveal (ONLY rendered when phase === 'ENDED') */}
          {postGameRoute.length > 1 && (
            <polyline
              points={postGameRoute
                .map(h => nodeById.get(h.nodeId))
                .filter(Boolean)
                .map(n => {
                  const pt = getCoord(n);
                  return `${pt.x},${pt.y}`;
                })
                .join(' ')}
              fill="none"
              stroke="#be123c"
              strokeWidth="4.5"
              strokeDasharray="8 5"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.9"
            />
          )}

          {/* Nodes */}
          {MAP_NODES.map(n => {
            const pt = getCoord(n);
            const reg = REGION_BY_ID.get(n.region);
            const isSelected = selectedNodeId === n.id;
            const isReachable = reachableOptions.has(n.id);
            const isMe = myNodeId === n.id;
            const isFugitive = fugitiveNodeId === n.id;
            const isLastReveal = revealNodeId === n.id && !isFugitive;
            const detsHere = detectivesByNode.get(n.id) || [];

            return (
              <g
                key={n.id}
                data-node-id={n.id}
                role="button"
                tabIndex={0}
                aria-label={`${n.name}, ${reg?.name || ''}${n.escape ? ', escape point' : ''}${isReachable ? ', reachable' : ''}`}
                className="cursor-pointer outline-none"
                onClick={() => onSelectNode?.(n.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectNode?.(n.id); } }}
              >
                {/* Scheduled reveal or reported sighting pulse */}
                {(isLastReveal || sightingNodeId === n.id) && (
                  <circle cx={pt.x} cy={pt.y} r="19" fill="none" stroke={isLastReveal ? '#be123c' : '#ea580c'} strokeWidth="3" className="ci-reveal-pulse" />
                )}
                {/* Reachable ring */}
                {isReachable && (
                  <circle cx={pt.x} cy={pt.y} r="16" fill="rgba(234,88,12,0.16)" stroke="#ea580c" strokeWidth="2.2" />
                )}
                {/* Selected ring */}
                {isSelected && (
                  <circle cx={pt.x} cy={pt.y} r="18" fill="none" stroke="#14213d" strokeWidth="3" />
                )}
                {/* Node body */}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={n.escape ? 11.5 : n.kind === 'hub' ? 9.5 : 8}
                  fill={isFugitive ? '#be123c' : isMe ? '#0d9488' : n.escape && showEscapeHighlight ? '#f59e0b' : '#fffdf8'}
                  stroke={isFugitive ? '#fff' : reg?.color || '#14213d'}
                  strokeWidth={isFugitive ? 3 : 2.8}
                />
                {n.escape && (
                  <text x={pt.x} y={pt.y - 14} textAnchor="middle" fill="#b45309" fontSize="9.5" fontWeight="800">
                    EXIT
                  </text>
                )}
                {/* Detective badges */}
                {detsHere.length > 0 && (
                  <g transform={`translate(${pt.x + 9}, ${pt.y - 9})`}>
                    <circle r="8.5" fill="#14213d" stroke="#fff" strokeWidth="1.5" />
                    <text y="3" textAnchor="middle" fill="#fff" fontSize="8.5" fontWeight="800">
                      {detsHere.length > 1 ? detsHere.length : 'D'}
                    </text>
                  </g>
                )}
                {/* Fugitive marker (self or reveal) */}
                {(isFugitive || isLastReveal) && (
                  <g transform={`translate(${pt.x - 10}, ${pt.y - 10})`}>
                    <circle r="8.5" fill="#be123c" stroke="#fff" strokeWidth="1.5" />
                    <text y="3" textAnchor="middle" fill="#fff" fontSize="8.5" fontWeight="800">F</text>
                  </g>
                )}
                {/* Label */}
                <text
                  x={pt.x}
                  y={pt.y + 18}
                  textAnchor="middle"
                  fill="#14213d"
                  fontSize="9.5"
                  fontWeight="700"
                  paintOrder="stroke"
                  stroke="#faf5ea"
                  strokeWidth="3"
                >
                  {n.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Legend & honesty note */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-[#d8ccb8] bg-[#fffdf8] text-[11px] font-bold text-[#4b5568]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1"><span className="h-0.5 w-4 border-t-2 border-dashed border-[#475569]" /> Walk</span>
          <span className="inline-flex items-center gap-1"><span className="h-0.5 w-4 bg-[#ea580c]" /> Bus</span>
          <span className="inline-flex items-center gap-1"><span className="h-1 w-4 rounded bg-[#0d9488]" /> Metro</span>
          <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-full bg-[#14213d] inline-block" /> Detective</span>
          <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-full bg-[#be123c] inline-block" /> Fugitive / Reveal</span>
        </div>
        <span className="text-[10px] opacity-80">
          {mapMode === 'geo' ? 'Approximate city layout · ' : ''}Gameplay abstraction graph (not real transit routes)
        </span>
      </div>
    </div>
  );
}
