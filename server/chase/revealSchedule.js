export function isRevealRound(round, revealRounds) {
  return Array.isArray(revealRounds) && revealRounds.includes(round);
}

export function createClueEntry({ round, step = 1, transport, isBlackTicket = false, revealedNodeId = null }) {
  return {
    round,
    step,
    transport: isBlackTicket ? 'black' : transport,
    revealedNodeId: revealedNodeId || null,
  };
}
