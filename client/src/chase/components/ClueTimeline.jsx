import { Eye, Footprints } from 'lucide-react';
import { nodeName, transportColor, transportLabel } from '../utils/chaseFormatters.js';

export default function ClueTimeline({ clues = [], revealRounds = [] }) {
  return (
    <div className="ci-card p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4b5568]">Clue Timeline</h3>
        <span className="text-[10px] font-bold text-[#4b5568]">Reveals: R{revealRounds.join(', R')}</span>
      </div>
      <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
        {clues.length === 0 ? (
          <p className="text-xs text-[#4b5568]/70 italic">No Fugitive clues yet.</p>
        ) : [...clues].reverse().map((c, idx) => (
          <div
            key={`${c.round}-${c.step}-${idx}`}
            className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs border ${
              c.revealedNodeId ? 'bg-[#ffe4e6] border-[#fda4af] text-[#9f1239]' : 'bg-[#f6f0e4] border-[#d8ccb8] text-[#14213d]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 font-extrabold">
              {c.revealedNodeId ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <Footprints className="h-3.5 w-3.5 shrink-0" />}
              R{c.round}{c.step === 2 ? ' (Step 2)' : ''}
            </span>
            <span className="font-bold truncate">
              {c.revealedNodeId ? `Spotted: ${nodeName(c.revealedNodeId)}` : transportLabel(c.transport)}
            </span>
            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: transportColor(c.transport) }} aria-hidden="true" />
          </div>
        ))}
      </div>
    </div>
  );
}
