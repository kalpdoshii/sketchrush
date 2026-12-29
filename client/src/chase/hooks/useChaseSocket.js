import { useCallback, useEffect, useRef, useState } from 'react';
import { socket } from '../../socket.js';

export const CHASE_ACK_TIMEOUT_MS = 10000;

/**
 * Per-call acknowledgement helper with single-settlement guarantee,
 * immediate disconnect failure, and bounded timeout cleanup.
 */
export function emitWithAckWithTimeout(socketInstance, eventName, payload = {}, timeoutMs = CHASE_ACK_TIMEOUT_MS) {
  return new Promise(resolve => {
    if (!socketInstance?.connected) {
      resolve({ error: 'Disconnected from server. Reconnecting…' });
      return;
    }

    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      socketInstance.off?.('disconnect', onDisconnect);
    };

    const settle = result => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result || {});
    };

    const onDisconnect = () => {
      settle({ error: 'Connection lost before server responded. Reconnecting…' });
    };

    timer = setTimeout(() => {
      settle({ error: 'Request timed out. Please try again.' });
    }, timeoutMs);

    socketInstance.once?.('disconnect', onDisconnect);
    try {
      socketInstance.emit(eventName, payload, ack => {
        settle(ack || {});
      });
    } catch {
      settle({ error: 'Failed to send request to server.' });
    }
  });
}

/**
 * Reuses the existing SketchRush Socket.IO singleton.
 * Session credentials live strictly in memory (useRef) — never localStorage/sessionStorage.
 */
export function useChaseSocket() {
  const [state, setState] = useState(null);
  const [chat, setChat] = useState([]);
  const [connected, setConnected] = useState(socket.connected);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rejoinNotice, setRejoinNotice] = useState('');
  const [endedNotice, setEndedNotice] = useState(null);

  const credsRef = useRef(null); // { code, playerId, sessionToken } — in memory only

  const emitWithAck = useCallback(
    (eventName, payload = {}) => emitWithAckWithTimeout(socket, eventName, payload, CHASE_ACK_TIMEOUT_MS),
    []
  );

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      const creds = credsRef.current;
      if (creds) {
        socket.emit('chase:room:rejoin', creds, res => {
          if (res?.ok) {
            setRejoinNotice('Reconnected to your room.');
            setTimeout(() => setRejoinNotice(''), 3000);
          } else {
            credsRef.current = null;
            setState(null);
            setError(res?.error || 'Reconnect window expired. Please join again.');
          }
        });
      }
    };
    const onDisconnect = () => setConnected(false);
    const onState = nextState => {
      setState(nextState);
      if (Array.isArray(nextState?.chat)) setChat(nextState.chat);
      if (nextState?.phase === 'WAITING') setEndedNotice(null);
    };
    const onChat = entry => {
      setChat(prev => [...prev.slice(-49), entry]);
    };
    const onError = payload => {
      if (payload?.message) setError(payload.message);
    };
    const onEnded = payload => {
      setEndedNotice(payload || null);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('chase:state', onState);
    socket.on('chase:chat', onChat);
    socket.on('chase:error', onError);
    socket.on('chase:ended', onEnded);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('chase:state', onState);
      socket.off('chase:chat', onChat);
      socket.off('chase:error', onError);
      socket.off('chase:ended', onEnded);
    };
  }, []);

  const createRoom = useCallback(async (name, avatar = 0) => {
    setBusy(true); setError('');
    const res = await emitWithAck('chase:room:create', { name, avatar });
    setBusy(false);
    if (res.error) { setError(res.error); return { ok: false, error: res.error }; }
    credsRef.current = { code: res.code, playerId: res.playerId, sessionToken: res.sessionToken };
    return { ok: true, code: res.code };
  }, [emitWithAck]);

  const joinRoom = useCallback(async (code, name, avatar = 0) => {
    setBusy(true); setError('');
    const res = await emitWithAck('chase:room:join', { code, name, avatar });
    setBusy(false);
    if (res.error) { setError(res.error); return { ok: false, error: res.error }; }
    credsRef.current = { code: res.code, playerId: res.playerId, sessionToken: res.sessionToken };
    return { ok: true, code: res.code };
  }, [emitWithAck]);

  const rejoinWithHandoff = useCallback(async handoff => {
    if (!handoff?.roomCode || !handoff?.playerId || !handoff?.sessionToken) {
      const msg = 'Missing game handoff credentials.';
      setError(msg);
      return { ok: false, error: msg };
    }
    const creds = {
      code: handoff.roomCode,
      playerId: handoff.playerId,
      sessionToken: handoff.sessionToken,
    };
    setBusy(true);
    setError('');
    const res = await emitWithAck('chase:room:rejoin', creds);
    setBusy(false);
    if (res?.error) {
      credsRef.current = null;
      setState(null);
      setError(res.error);
      return { ok: false, error: res.error };
    }
    credsRef.current = creds;
    return { ok: true, code: res.code, playerId: res.playerId };
  }, [emitWithAck]);

  const leaveRoom = useCallback(async () => {
    setBusy(true);
    await emitWithAck('chase:room:leave', {});
    credsRef.current = null;
    setState(null);
    setChat([]);
    setEndedNotice(null);
    setError('');
    setBusy(false);
  }, [emitWithAck]);

  const setReady = useCallback(ready => emitWithAck('chase:player:ready', { ready }), [emitWithAck]);
  const updateConfig = useCallback(patch => emitWithAck('chase:config:update', patch), [emitWithAck]);
  const startGame = useCallback(() => emitWithAck('chase:game:start', {}), [emitWithAck]);
  const sendMove = useCallback(move => emitWithAck('chase:move:request', move), [emitWithAck]);
  const useAbility = useCallback(input => emitWithAck('chase:ability:use', input), [emitWithAck]);
  const sendChat = useCallback(text => emitWithAck('chase:chat:send', { text }), [emitWithAck]);
  const rematch = useCallback(() => emitWithAck('chase:game:rematch', {}), [emitWithAck]);
  const approveDisplay = useCallback(pairingCode => emitWithAck('chase:display:pair:approve', { pairingCode }), [emitWithAck]);
  const revokeDisplay = useCallback(displayId => emitWithAck('chase:display:revoke', { displayId }), [emitWithAck]);
  const revokeAllDisplays = useCallback(() => emitWithAck('chase:display:revoke-all', {}), [emitWithAck]);

  return {
    state,
    chat,
    connected,
    busy,
    error,
    setError,
    rejoinNotice,
    endedNotice,
    createRoom,
    joinRoom,
    rejoinWithHandoff,
    leaveRoom,
    setReady,
    updateConfig,
    startGame,
    sendMove,
    useAbility,
    sendChat,
    rematch,
    approveDisplay,
    revokeDisplay,
    revokeAllDisplays,
  };
}
