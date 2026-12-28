import { useState } from 'react';
import { Send } from 'lucide-react';

export default function GameChat({ messages = [], onSend, connected = true }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');

  const submit = async e => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || !connected || sending) return;
    setSending(true);
    setErr('');
    const res = await onSend?.(clean);
    setSending(false);
    if (res?.error) setErr(res.error);
    else setText('');
  };

  return (
    <div className="ci-card p-3 flex flex-col gap-2">
      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#4b5568]">Room Chat</h3>
      <div className="max-h-40 min-h-20 overflow-y-auto space-y-1.5 pr-1 text-xs" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <p className="text-[#4b5568]/70 italic">No messages yet. Coordinate or bluff!</p>
        ) : messages.map(m => (
          <div key={m.id} className="rounded-lg bg-[#efe6d5]/65 px-2.5 py-1.5">
            <span className="font-extrabold text-[#14213d]">{m.name}: </span>
            <span className="text-[#334155] break-words">{m.text}</span>
          </div>
        ))}
      </div>
      {err && <p role="alert" className="text-[11px] font-bold text-[#be123c]">{err}</p>}
      <form onSubmit={submit} className="flex gap-1.5">
        <input
          id="chase-chat-input"
          name="chat"
          className="ci-input flex-1 text-xs py-1.5"
          placeholder="Message (max 140 chars)"
          maxLength={140}
          disabled={!connected}
          value={text}
          onChange={e => setText(e.target.value)}
        />
        <button type="submit" disabled={!connected || !text.trim() || sending} className="ci-btn-primary px-3 py-1.5" aria-label="Send message">
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
