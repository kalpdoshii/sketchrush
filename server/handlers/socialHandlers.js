import { randomUUID } from 'crypto';
import {
  ALLOWED_FRAMES,
  ALLOWED_MOODS,
  ALLOWED_QUICK_CHATS,
  ALLOWED_REACTIONS,
  ALLOWED_TAUNTS,
} from '../config.js';

export function registerSocialHandlers({ io, on, ctx, engine }) {
  on('mood:set', ({ mood }) => {
    const [r, p] = ctx();
    if (p && ALLOWED_MOODS.has(mood)) {
      p.mood = mood;
      engine.sync(r);
    }
  });

  on('frame:set', ({ frame }) => {
    const [r, p] = ctx();
    if (p && ALLOWED_FRAMES.has(frame)) {
      p.frame = frame;
      engine.sync(r);
    }
  });

  on('react', ({ emoji }) => {
    const [r, p] = ctx();
    if (!p || !ALLOWED_REACTIONS.has(emoji)) return;
    if (r.stats && r.drawerId && ['DRAWING', 'TURN_REVEAL'].includes(r.phase)) {
      r.stats.fav.set(r.drawerId, (r.stats.fav.get(r.drawerId) || 0) + 1);
    }
    io.to(r.code + ':tv').emit('react', { id: randomUUID(), emoji, name: p.name });
  });

  on('taunt', ({ kind }) => {
    const [r, p] = ctx();
    if (!p || !ALLOWED_TAUNTS.has(kind)) return;
    io.to(r.code + ':tv').emit('taunt', { id: randomUUID(), kind, name: p.name });
  });

  on('chat:quick', ({ text }) => {
    const [r, p] = ctx();
    if (!p || !ALLOWED_QUICK_CHATS.has(text)) return;
    engine.addFeed(r, { name: p.name, avatar: p.avatar, text });
    engine.sync(r);
  });
}
