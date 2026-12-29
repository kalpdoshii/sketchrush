import { useCallback, useEffect, useRef, useState } from 'react';
import { socket } from '../socket.js';
import { CHASE_ACK_TIMEOUT_MS, emitWithAckWithTimeout } from '../chase/hooks/useChaseSocket.js';

/**
 * Reusable Unified Party client hook (Phase 10 Foundation).
 * Reuses the existing SketchRush Socket.IO singleton (zero duplicate connections)
 * and keeps credentials strictly in memory (useRef).
 */
export function usePartySocket() {
  const [party, setParty] = useState(null);
  const [connected, setConnected] = useState(socket.connected);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [transition, setTransition] = useState(null);
  const [closedNotice, setClosedNotice] = useState(null);
  const [hostNotice, setHostNotice] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [handoff, setHandoff] = useState(null);

  const credsRef = useRef(null); // { code, participantId, sessionToken } — in memory only
  const stateVersionRef = useRef(0);
  const snapshotInFlightRef = useRef(false);

  const emitWithAck = useCallback(
    (eventName, payload = {}) => emitWithAckWithTimeout(socket, eventName, payload, CHASE_ACK_TIMEOUT_MS),
    []
  );

  const applyVersionedState = useCallback((next, { fromSnapshot = false } = {}) => {
    if (!next) return;
    const nextVersion = Number.isInteger(next.stateVersion) ? next.stateVersion : 0;
    const curVersion = stateVersionRef.current;
    if (nextVersion > 0 && curVersion > 0 && nextVersion < curVersion) {
      return; // Ignore stale out-of-order state snapshot
    }
    if (!fromSnapshot && nextVersion > 0 && curVersion > 0 && nextVersion > curVersion + 1 && !snapshotInFlightRef.current) {
      snapshotInFlightRef.current = true;
      emitWithAck('party:snapshot', {}).then(res => {
        snapshotInFlightRef.current = false;
        if (res?.ok && res.snapshot) {
          applyVersionedState(res.snapshot, { fromSnapshot: true });
        }
      });
    }
    if (nextVersion > 0) stateVersionRef.current = Math.max(curVersion, nextVersion);
    setParty(next);
    setClosedNotice(null);
  }, [emitWithAck]);

  useEffect(() => {
    let active = true;
    const onConnect = () => {
      if (!active) return;
      setConnected(true);
      const creds = credsRef.current;
      if (creds) {
        setStatusNotice('Reconnecting and restoring your party seat…');
        emitWithAck('party:rejoin', creds).then(res => {
          if (!active) return;
          if (res?.error) {
            credsRef.current = null;
            stateVersionRef.current = 0;
            setParty(null);
            setStatusNotice('');
            setError(res.error);
          } else {
            setStatusNotice('');
          }
        });
      }
    };
    const onDisconnect = () => {
      if (!active) return;
      setConnected(false);
      if (credsRef.current) setStatusNotice('Connection lost. Waiting to reconnect…');
    };
    const onState = next => {
      if (!active) return;
      applyVersionedState(next);
    };
    const onTransition = payload => { if (active) setTransition(payload || null); };
    const onCompleted = payload => {
      if (!active) return;
      const gameLabel = payload?.gameId === 'chase' ? 'CHASE INDIA' : 'SketchRush';
      setStatusNotice(`${gameLabel} finished — returning everyone to the lobby.`);
    };
    const onReturned = () => {
      if (!active) return;
      setTransition(null);
      setHandoff(null);
      setStatusNotice('Back in the party lobby. Ready for the next game.');
      setTimeout(() => { if (active) setStatusNotice(''); }, 3500);
    };
    const onHandoff = payload => {
      if (!active || !payload?.gameId) return;
      setHandoff(payload);
    };
    const onClosed = payload => {
      if (!active) return;
      credsRef.current = null;
      stateVersionRef.current = 0;
      setParty(null);
      setTransition(null);
      setHandoff(null);
      setHostNotice('');
      setStatusNotice('');
      setClosedNotice(payload || { reason: 'closed' });
    };
    const onHostChanged = payload => {
      if (!active || !payload?.hostId) return;
      setHostNotice(payload.hostId === credsRef.current?.participantId ? 'You are now the party host.' : 'Host ownership transferred.');
      setTimeout(() => { if (active) setHostNotice(''); }, 4000);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('party:state', onState);
    socket.on('party:game:transition', onTransition);
    socket.on('party:game:completed', onCompleted);
    socket.on('party:game:handoff', onHandoff);
    socket.on('party:returned', onReturned);
    socket.on('party:closed', onClosed);
    socket.on('party:host:changed', onHostChanged);

    return () => {
      active = false;
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('party:state', onState);
      socket.off('party:game:transition', onTransition);
      socket.off('party:game:completed', onCompleted);
      socket.off('party:game:handoff', onHandoff);
      socket.off('party:returned', onReturned);
      socket.off('party:closed', onClosed);
      socket.off('party:host:changed', onHostChanged);
    };
  }, [emitWithAck, applyVersionedState]);

  const createParty = useCallback(async (name, avatar = 0, maxPlayers) => {
    setBusy(true); setError('');
    stateVersionRef.current = 0;
    const res = await emitWithAck('party:create', { name, avatar, ...(maxPlayers ? { maxPlayers } : {}) });
    setBusy(false);
    if (res.error) { setError(res.error); return { ok: false, error: res.error }; }
    credsRef.current = { code: res.code, participantId: res.participantId, sessionToken: res.sessionToken };
    return { ok: true, ...res };
  }, [emitWithAck]);

  const joinParty = useCallback(async (code, name, avatar = 0) => {
    setBusy(true); setError('');
    stateVersionRef.current = 0;
    const res = await emitWithAck('party:join', { code, name, avatar });
    setBusy(false);
    if (res.error) { setError(res.error); return { ok: false, error: res.error }; }
    credsRef.current = { code: res.code, participantId: res.participantId, sessionToken: res.sessionToken };
    return { ok: true, ...res };
  }, [emitWithAck]);

  const leaveParty = useCallback(async () => {
    setBusy(true);
    const res = await emitWithAck('party:leave', {});
    credsRef.current = null;
    stateVersionRef.current = 0;
    setParty(null);
    setTransition(null);
    setHandoff(null);
    setStatusNotice('');
    setBusy(false);
    return res;
  }, [emitWithAck]);

  const requestSnapshot = useCallback(async () => {
    const res = await emitWithAck('party:snapshot', {});
    if (res?.ok && res.snapshot) applyVersionedState(res.snapshot, { fromSnapshot: true });
    return res;
  }, [emitWithAck, applyVersionedState]);

  const closeParty = useCallback(() => emitWithAck('party:close', {}), [emitWithAck]);
  const listGames = useCallback(() => emitWithAck('party:games:list', {}), [emitWithAck]);
  const selectGame = useCallback(gameId => emitWithAck('party:game:select', { gameId }), [emitWithAck]);
  const startGame = useCallback((gameId, idempotencyKey) => emitWithAck('party:game:start', {
    ...(typeof gameId === 'string' && gameId ? { gameId } : {}),
    ...(typeof idempotencyKey === 'string' && idempotencyKey.trim() ? { idempotencyKey: idempotencyKey.trim() } : {}),
  }), [emitWithAck]);
  const returnToLobby = useCallback(idempotencyKey => emitWithAck('party:game:return',
    typeof idempotencyKey === 'string' && idempotencyKey.trim() ? { idempotencyKey: idempotencyKey.trim() } : {}
  ), [emitWithAck]);
  const requestHandoff = useCallback(() => emitWithAck('party:controller:handoff', {}), [emitWithAck]);
  const approveDisplay = useCallback(pairingCode => emitWithAck('party:display:pair:approve', { pairingCode }), [emitWithAck]);
  const revokeDisplay = useCallback(displayId => emitWithAck('party:display:revoke', { displayId }), [emitWithAck]);

  return {
    party,
    role: party?.viewerRole || null,
    isHost: party?.viewerRole === 'host',
    connected,
    busy,
    error,
    setError,
    transition,
    handoff,
    closedNotice,
    hostNotice,
    statusNotice,
    createParty,
    joinParty,
    leaveParty,
    closeParty,
    listGames,
    selectGame,
    startGame,
    returnToLobby,
    requestHandoff,
    requestSnapshot,
    approveDisplay,
    revokeDisplay,
  };
}
