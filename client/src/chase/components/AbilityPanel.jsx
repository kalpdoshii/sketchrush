import { useState } from 'react';
import { CloudFog, EyeOff, MapPin, Radar, Repeat, ShieldBan, Sparkles, Users } from 'lucide-react';
import { makeActionId } from '../utils/chaseFormatters.js';
import { MAP_EDGES, MAP_NODES, MAP_REGIONS } from '../utils/mapData.js';

const FUGITIVE_ABILITIES = [
  { id: 'smoke_screen', name: 'Smoke Screen', Icon: CloudFog, desc: 'Mask next scheduled reveal.' },
  { id: 'decoy', name: 'Decoy', Icon: MapPin, desc: 'Plant a false sighting clue.', needs: 'node' },
  { id: 'shortcut', name: 'Shortcut', Icon: Repeat, desc: 'Take 2 legal moves this turn.' },
  { id: 'disguise', name: 'Disguise', Icon: EyeOff, desc: 'Hide next clue transport.' },
];

const DETECTIVE_ABILITIES = [
  { id: 'roadblock', name: 'Roadblock', Icon: ShieldBan, desc: 'Block 1 edge for 1 round.', needs: 'edge' },
  { id: 'surveillance', name: 'Surveillance', Icon: Radar, desc: 'Reveal recent Fugitive district.' },
  { id: 'team_search', name: 'Team Search', Icon: Users, desc: 'Shared team district scan.', needs: 'region', team: true },
  { id: 'rapid_response', name: 'Rapid Response', Icon: Sparkles, desc: 'Extra legal Detective move.' },
];

export default function AbilityPanel({ state, selectedNodeId, connected, onUseAbility }) {
  const [pickedEdge, setPickedEdge] = useState('');
  const [pickedRegion, setPickedRegion] = useState(MAP_REGIONS[0]?.id || '');
  const [pendingId, setPendingId] = useState('');
  const [feedback, setFeedback] = useState(null);

  const isMyTurn = state?.phase === 'ACTIVE' && state?.activePlayerId === state?.viewerId;
  const isFugitive = state?.viewerRole === 'fugitive';
  const list = isFugitive ? FUGITIVE_ABILITIES : DETECTIVE_ABILITIES;
  const charges = state?.abilities?.charges || {};
  const teamCharges = state?.abilities?.teamCharges || {};

  const activate = async ab => {
    if (!isMyTurn || !connected || pendingId) return;
    const target = {};
    if (ab.needs === 'node') {
      if (!selectedNodeId) {
        setFeedback({ err: true, text: 'Tap a non-escape node on the map first for Decoy.' });
        return;
      }
      target.nodeId = selectedNodeId;
    } else if (ab.needs === 'edge') {
      if (!pickedEdge) {
        setFeedback({ err: true, text: 'Choose a route edge for Roadblock.' });
        return;
      }
      target.edgeId = pickedEdge;
    } else if (ab.needs === 'region') {
      target.regionId = pickedRegion;
    }

    setPendingId(ab.id);
    setFeedback(null);
    const res = await onUseAbility?.({
      abilityId: ab.id,
      target: Object.keys(target).length ? target : null,
      actionId: makeActionId(),
    });
    setPendingId('');
    if (res?.error) setFeedback({ err: true, text: res.error });
    else setFeedback({ err: false, text: res?.message || `${ab.name} activated!` });
  };

  return (
    <div className="ci-card p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4b5568]">Special Abilities</h3>
        <span className="text-[10px] font-bold text-[#4b5568]">{isMyTurn ? 'Ready' : 'Your turn only'}</span>
      </div>

      {/* Target pickers for Detective abilities */}
      {!isFugitive && (
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <select
            id="chase-roadblock-edge"
            name="roadblockEdge"
            aria-label="Roadblock edge"
            value={pickedEdge}
            onChange={e => setPickedEdge(e.target.value)}
            className="ci-input py-1 px-2 text-[11px]"
          >
            <option value="">Edge for Roadblock…</option>
            {MAP_EDGES.map(e => {
              const a = MAP_NODES.find(n => n.id === e.from)?.name || e.from;
              const b = MAP_NODES.find(n => n.id === e.to)?.name || e.to;
              return <option key={e.id} value={e.id}>{a} ↔ {b}</option>;
            })}
          </select>
          <select
            id="chase-team-search-region"
            name="teamSearchRegion"
            aria-label="Team Search district"
            value={pickedRegion}
            onChange={e => setPickedRegion(e.target.value)}
            className="ci-input py-1 px-2 text-[11px]"
          >
            {MAP_REGIONS.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        {list.map(ab => {
          const left = ab.team ? (teamCharges[ab.id] ?? 0) : (charges[ab.id] ?? 0);
          const disabled = !isMyTurn || !connected || left <= 0 || Boolean(pendingId);
          const Icon = ab.Icon;
          return (
            <button
              key={ab.id}
              type="button"
              disabled={disabled}
              title={ab.desc}
              onClick={() => activate(ab)}
              className="ci-touch-btn rounded-xl border border-[#d8ccb8] bg-[#faf5ea] hover:bg-[#ffedd5] hover:border-[#fdba74] p-2.5 text-left transition disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#14213d]">
                  <Icon className="h-3.5 w-3.5 text-[#ea580c]" aria-hidden="true" />
                  {ab.name}
                </span>
                <span className="text-[10px] font-extrabold text-[#0d9488] tabular-nums">×{left}</span>
              </div>
              <p className="text-[10px] text-[#4b5568] leading-tight mt-0.5">{ab.desc}</p>
            </button>
          );
        })}
      </div>

      {feedback && (
        <p role={feedback.err ? 'alert' : 'status'} className={`text-[11px] font-bold ${feedback.err ? 'text-[#be123c]' : 'text-[#0f766e]'}`}>
          {feedback.text}
        </p>
      )}
    </div>
  );
}
