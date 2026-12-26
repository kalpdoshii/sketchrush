import { Trophy, RotateCcw, LogOut } from 'lucide-react';
import { nodeName } from '../utils/chaseFormatters.js';

export default function ChaseResults({ state, onRematch, onLeave }) {
  const isDisplay = state?.viewerRole === 'display';
  const isHost = !isDisplay && Boolean(state?.viewerId) && state?.viewerId === state?.hostId;
  const result = state?.result;
  const fugWon = result?.winnerRole === 'fugitive';

  return (
    <div className="ci-card p-5 space-y-4">
      <div className="text-center space-y-1">
        <div className={`mx-auto grid h-12 w-12 place-items-center rounded-2xl ${fugWon ? 'bg-[#ffe4e6] text-[#be123c]' : 'bg-[#ccfbf1] text-[#0f766e]'}`}>
          <Trophy className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="text-2xl font-extrabold text-[#14213d]">
          {fugWon ? 'Fugitive Wins!' : 'Detectives Win!'}
        </h2>
        <p className="text-sm font-bold text-[#4b5568]">
          {result?.endReason === 'captured' && `Captured at ${nodeName(result.captureNodeId)}!`}
          {result?.endReason === 'escaped' && 'The Fugitive reached an Ahmedabad exit point!'}
          {result?.endReason === 'survived' && `The Fugitive survived all ${state?.maxRounds} rounds!`}
        </p>
      </div>

      {Array.isArray(result?.fugitiveRoute) && result.fugitiveRoute.length > 0 && (
        <div className="rounded-xl border border-[#d8ccb8] bg-[#faf5ea] p-3 space-y-1.5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4b5568]">
            Revealed Fugitive Route ({result.fugitiveRoute.length} stops)
          </h3>
          <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
            {result.fugitiveRoute.map((h, i) => (
              <span key={i} className="rounded-full bg-white border border-[#d8ccb8] px-2 py-0.5 text-[#14213d]">
                R{h.round}: {nodeName(h.nodeId)}{h.isBlackTicket ? ' (Black)' : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      {!isDisplay && (
        <div className="flex flex-wrap gap-2 justify-center">
          {isHost && (
            <button type="button" onClick={onRematch} className="ci-btn-saffron px-5 py-2.5 text-sm inline-flex items-center gap-1.5">
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Rematch
            </button>
          )}
          <button type="button" onClick={onLeave} className="ci-btn-outline px-5 py-2.5 text-sm inline-flex items-center gap-1.5">
            <LogOut className="h-4 w-4" aria-hidden="true" /> Leave Room
          </button>
        </div>
      )}
    </div>
  );
}
