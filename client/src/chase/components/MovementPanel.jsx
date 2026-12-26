import { useState } from 'react';
import { ArrowRight, Bus, EyeOff, Footprints, Repeat, TrainFront } from 'lucide-react';
import { makeActionId, nodeName, regionName } from '../utils/chaseFormatters.js';
import { NODE_BY_ID } from '../utils/mapData.js';

const TRANSPORT_META = {
  walk: { label: 'Walk', Icon: Footprints, color: '#475569' },
  bus: { label: 'Bus', Icon: Bus, color: '#ea580c' },
  metro: { label: 'Metro', Icon: TrainFront, color: '#0d9488' },
};

export default function MovementPanel({ state, selectedNodeId, reachableOptions, connected, onMove, onClearSelection }) {
  const [useBlack, setUseBlack] = useState(false);
  const [useDouble, setUseDouble] = useState(false);
  const [pending, setPending] = useState(false);
  const [moveError, setMoveError] = useState('');

  const self = state?.self;
  const isMyTurn = state?.phase === 'ACTIVE' && state?.activePlayerId === state?.viewerId;
  const isFugitive = state?.viewerRole === 'fugitive';
  const tickets = self?.tickets || {};
  const availableTransports = selectedNodeId && reachableOptions.has(selectedNodeId)
    ? [...reachableOptions.get(selectedNodeId)]
    : [];
  const selectedNode = selectedNodeId ? NODE_BY_ID.get(selectedNodeId) : null;

  const submit = async transport => {
    if (!isMyTurn || !connected || pending || !selectedNodeId) return;
    setPending(true);
    setMoveError('');
    const res = await onMove?.({
      toNodeId: selectedNodeId,
      transport,
      useBlack: isFugitive && useBlack,
      useDouble: isFugitive && useDouble && !self?.pendingDoubleMove,
      actionId: makeActionId(),
    });
    setPending(false);
    if (res?.error) {
      setMoveError(res.error);
    } else {
      setUseBlack(false);
      setUseDouble(false);
      onClearSelection?.();
    }
  };

  return (
    <div className="ci-card p-3 space-y-3">
      {/* Ticket Inventory */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4b5568]">Your Tickets</h3>
          <span className="text-[11px] font-bold text-[#14213d]">At: {nodeName(self?.nodeId)}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-center text-xs">
          {['walk', 'bus', 'metro'].map(t => {
            const { label, Icon, color } = TRANSPORT_META[t];
            return (
              <div key={t} className="rounded-xl border border-[#d8ccb8] bg-[#faf5ea] py-1.5 px-1">
                <Icon className="h-3.5 w-3.5 mx-auto" style={{ color }} aria-hidden="true" />
                <p className="font-extrabold tabular-nums text-[#14213d]">{tickets[t] ?? 0}</p>
                <p className="text-[10px] font-bold text-[#4b5568]">{label}</p>
              </div>
            );
          })}
        </div>
        {isFugitive && (
          <div className="grid grid-cols-2 gap-1.5 text-center text-xs">
            <button
              type="button"
              disabled={!isMyTurn || (tickets.black || 0) <= 0}
              onClick={() => setUseBlack(v => !v)}
              aria-pressed={useBlack}
              className={`ci-touch-btn rounded-xl border py-2 px-2 font-extrabold transition inline-flex items-center justify-center gap-1 ${
                useBlack ? 'bg-[#14213d] text-white border-[#14213d]' : 'bg-white border-[#d8ccb8] text-[#14213d]'
              } disabled:opacity-45`}
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> Black ({tickets.black ?? 0})
            </button>
            <button
              type="button"
              disabled={!isMyTurn || (tickets.double || 0) <= 0 || self?.pendingDoubleMove}
              onClick={() => setUseDouble(v => !v)}
              aria-pressed={useDouble}
              className={`ci-touch-btn rounded-xl border py-2 px-2 font-extrabold transition inline-flex items-center justify-center gap-1 ${
                useDouble ? 'bg-[#ea580c] text-white border-[#c2410c]' : 'bg-white border-[#d8ccb8] text-[#14213d]'
              } disabled:opacity-45`}
            >
              <Repeat className="h-3.5 w-3.5" aria-hidden="true" /> 2× Move ({tickets.double ?? 0})
            </button>
          </div>
        )}
      </div>

      {/* Turn / Move Action */}
      <div className="border-t border-[#d8ccb8] pt-2.5 space-y-2">
        {self?.pendingDoubleMove && (
          <p className="rounded-lg bg-[#ffedd5] border border-[#fdba74] px-2.5 py-1.5 text-xs font-extrabold text-[#9a3412]">
            Double Move Step 2 — pick your next connected location!
          </p>
        )}
        {!isMyTurn ? (
          <p className="text-xs font-bold text-[#4b5568]">Waiting for the active player to move…</p>
        ) : !selectedNode ? (
          <p className="text-xs font-bold text-[#4b5568]">Tap a highlighted destination on the map to move.</p>
        ) : availableTransports.length === 0 ? (
          <p className="text-xs font-bold text-[#be123c]">
            {selectedNode.name} is not directly reachable with your current tickets.
          </p>
        ) : (
          <div className="space-y-1.5">
            <p className="text-xs font-extrabold text-[#14213d] flex items-center gap-1">
              <ArrowRight className="h-3.5 w-3.5 text-[#ea580c]" aria-hidden="true" />
              {selectedNode.name} <span className="font-normal text-[#4b5568]">({regionName(selectedNode.region)})</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {availableTransports.map(t => {
                const { label, Icon } = TRANSPORT_META[t];
                const canAfford = (isFugitive && useBlack && (tickets.black || 0) > 0) || (tickets[t] || 0) > 0;
                return (
                  <button
                    key={t}
                    type="button"
                    disabled={!canAfford || pending || !connected}
                    onClick={() => submit(t)}
                    className="ci-btn-saffron flex-1 min-w-20 py-2 px-2.5 text-xs inline-flex items-center justify-center gap-1"
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {pending ? 'Moving…' : useBlack && isFugitive ? `Black (${label})` : label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {moveError && <p role="alert" className="text-xs font-bold text-[#be123c]">{moveError}</p>}
      </div>
    </div>
  );
}
