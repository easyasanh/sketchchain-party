import { getRandomPrompt, pickUniquePrompts } from '../data/prompts';

export const PLAYER_COLORS = [
  '#e59f3c',
  '#2ec4b6',
  '#d64545',
  '#3b82f6',
  '#84cc16',
  '#f97316',
  '#a855f7',
  '#ec4899',
  '#14b8a6',
  '#eab308',
];

export const REACTION_EMOJIS = ['😂', '🔥', '🤯', '💀'];

export const DEFAULT_SETTINGS = {
  drawSeconds: 60,
  mode: 'classic', // 'classic' | 'random'
};

export const GUESS_SECONDS = 45;
export const WRITE_PROMPT_SECONDS = 45;

export function createInitialState(roomCode, initialSettings = {}) {
  return {
    roomCode: (roomCode || '').toUpperCase(),
    matchId: null,
    phase: 'LOBBY', // 'LOBBY' | 'WRITE_PROMPT' | 'PLAYING' | 'REVEAL'
    settings: {
      drawSeconds: clampDrawSeconds(initialSettings.drawSeconds ?? DEFAULT_SETTINGS.drawSeconds),
      mode: initialSettings.mode === 'random' ? 'random' : 'classic',
    },
    players: [], // { id, name, color, connected }
    playerOrder: [],
    chains: [], // { id, ownerId, entries: [] }
    stepIndex: 0,
    totalSteps: 0,
    stepType: null, // 'WRITE_PROMPT' | 'DRAW' | 'GUESS'
    stepDeadline: null,
    stepSubmissions: {},
    revealChainIndex: 0,
    revealEntryIndex: 0,
    reactionCounts: {},
    recentReactions: [],
  };
}

export function clampDrawSeconds(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return DEFAULT_SETTINGS.drawSeconds;
  return Math.max(20, Math.min(180, Math.round(num)));
}

export function updateSettings(state, partial) {
  const next = { ...state.settings };
  if (partial.drawSeconds !== undefined) {
    next.drawSeconds = clampDrawSeconds(partial.drawSeconds);
  }
  if (partial.mode === 'classic' || partial.mode === 'random') {
    next.mode = partial.mode;
  }
  return { ...state, settings: next };
}

export function addOrUpdatePlayer(state, { id, name, color }) {
  if (!id) return state;
  const cleanName = (name || 'Player').trim().slice(0, 18) || 'Player';
  const existingIdx = state.players.findIndex((p) => p.id === id);

  if (existingIdx !== -1) {
    const updated = [...state.players];
    updated[existingIdx] = {
      ...updated[existingIdx],
      connected: true,
      ...(state.phase === 'LOBBY'
        ? {
            name: cleanName,
            color: color || updated[existingIdx].color,
          }
        : {}),
    };
    return { ...state, players: updated };
  }

  // Only allow brand-new players to join during LOBBY (max 10)
  if (state.phase !== 'LOBBY' || state.players.length >= 10) {
    return state;
  }

  const usedColors = new Set(state.players.map((p) => p.color));
  const fallbackColor =
    PLAYER_COLORS.find((c) => !usedColors.has(c)) ||
    PLAYER_COLORS[state.players.length % PLAYER_COLORS.length];

  return {
    ...state,
    players: [
      ...state.players,
      {
        id,
        name: cleanName,
        color: color || fallbackColor,
        connected: true,
      },
    ],
  };
}

export function setPlayerDisconnected(state, playerId) {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId ? { ...p, connected: false } : p
    ),
  };
}

export function removePlayer(state, playerId) {
  return {
    ...state,
    players: state.players.filter((p) => p.id !== playerId),
  };
}

export function getAssignedChainIndex(state, playerId) {
  const n = state.playerOrder.length;
  if (n === 0) return -1;
  const pIdx = state.playerOrder.indexOf(playerId);
  if (pIdx === -1) return -1;

  if (state.phase === 'WRITE_PROMPT') {
    return pIdx;
  }

  if (state.phase === 'PLAYING') {
    // Classic mode: owner (offset 0) already wrote entry 0 in WRITE_PROMPT,
    // and totalSteps <= n - 1, so stepIndex in 1..(n-1) guarantees offset in 1..(n-1),
    // ensuring players NEVER receive their own chain back at 2 or 3+ players!
    // Random mode: entry 0 is curated (no human author), so offset = stepIndex - 1 in 0..(n-1).
    const offset =
      state.settings.mode === 'classic'
        ? ((state.stepIndex - 1) % Math.max(1, n - 1)) + 1
        : (state.stepIndex - 1) % n;
    return (pIdx - offset + n * 100) % n;
  }

  return -1;
}

export function startGame(state, lang = 'en') {
  const activePlayers = state.players.filter((p) => p.connected);
  const participants = activePlayers.length >= 2 ? activePlayers : state.players;
  if (participants.length < 2) return state;

  // Shuffle player order for fresh rotation every game
  const order = participants.map((p) => p.id);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  const now = Date.now();
  const matchId = `sketchchain-${state.roomCode}-${now}`;

  if (state.settings.mode === 'random') {
    const totalSteps = Math.min(order.length, 6);
    const prompts = pickUniquePrompts(order.length, lang);
    const chains = order.map((pid, idx) => ({
      id: `chain-${idx}-${now}`,
      ownerId: pid,
      entries: [
        {
          type: 'prompt',
          authorId: null,
          isCurated: true,
          text: prompts[idx],
        },
      ],
    }));

    return {
      ...state,
      matchId,
      phase: 'PLAYING',
      playerOrder: order,
      chains,
      stepIndex: 1,
      totalSteps,
      stepType: 'DRAW',
      stepDeadline: now + state.settings.drawSeconds * 1000,
      stepSubmissions: {},
      revealChainIndex: 0,
      revealEntryIndex: 0,
      reactionCounts: {},
      recentReactions: [],
    };
  }

  // Classic mode: owner writes prompt first, leaving (order.length - 1) non-owner players
  // so no player ever gets their own chain back!
  const totalSteps = Math.max(1, Math.min(order.length - 1, 6));
  const chains = order.map((pid, idx) => ({
    id: `chain-${idx}-${now}`,
    ownerId: pid,
    entries: [],
  }));

  return {
    ...state,
    matchId,
    phase: 'WRITE_PROMPT',
    playerOrder: order,
    chains,
    stepIndex: 0,
    totalSteps,
    stepType: 'WRITE_PROMPT',
    stepDeadline: now + WRITE_PROMPT_SECONDS * 1000,
    stepSubmissions: {},
    revealChainIndex: 0,
    revealEntryIndex: 0,
    reactionCounts: {},
    recentReactions: [],
  };
}

export function submitPlayerStep(state, playerId, payload, lang = 'en') {
  if (state.phase !== 'WRITE_PROMPT' && state.phase !== 'PLAYING') {
    return state;
  }
  if (!state.playerOrder.includes(playerId)) {
    return state;
  }

  const cleanText = typeof payload?.text === 'string' ? payload.text.trim().slice(0, 140) : '';
  const isSkipped = Boolean(payload?.skipped);
  const cleanImage =
    !isSkipped && typeof payload?.imageData === 'string' && payload.imageData
      ? payload.imageData
      : null;

  const nextSubmissions = {
    ...state.stepSubmissions,
    [playerId]: {
      text: cleanText,
      imageData: cleanImage,
      skipped: isSkipped || (!cleanText && !cleanImage),
      submittedAt: Date.now(),
    },
  };

  const updated = {
    ...state,
    stepSubmissions: nextSubmissions,
  };

  // Auto-advance as soon as every participating player has submitted
  const allSubmitted = updated.playerOrder.every((pid) => Boolean(updated.stepSubmissions[pid]));
  if (allSubmitted) {
    return advanceStep(updated, lang);
  }

  return updated;
}

export function advanceStep(state, lang = 'en') {
  if (state.phase !== 'WRITE_PROMPT' && state.phase !== 'PLAYING') {
    return state;
  }

  const usedPrompts = state.chains
    .map((c) => c.entries[0]?.text)
    .filter(Boolean);

  const nextChains = state.chains.map((chain) => ({
    ...chain,
    entries: [...chain.entries],
  }));

  for (const pid of state.playerOrder) {
    const chainIdx = getAssignedChainIndex(state, pid);
    if (chainIdx < 0 || chainIdx >= nextChains.length) continue;

    const sub = state.stepSubmissions[pid];

    if (state.phase === 'WRITE_PROMPT') {
      const promptText = sub?.text || getRandomPrompt(lang, usedPrompts);
      usedPrompts.push(promptText);
      nextChains[chainIdx].entries.push({
        type: 'prompt',
        authorId: pid,
        text: promptText,
        skipped: !sub?.text,
      });
    } else if (state.stepType === 'DRAW') {
      const hasValidImage = Boolean(!sub?.skipped && sub?.imageData);
      nextChains[chainIdx].entries.push({
        type: 'draw',
        authorId: pid,
        imageData: hasValidImage ? sub.imageData : null,
        skipped: !hasValidImage,
      });
    } else if (state.stepType === 'GUESS') {
      nextChains[chainIdx].entries.push({
        type: 'guess',
        authorId: pid,
        text: sub?.text || '???',
        skipped: !sub?.text,
      });
    }
  }

  // Transition WRITE_PROMPT -> PLAYING step 1 (DRAW)
  if (state.phase === 'WRITE_PROMPT') {
    return {
      ...state,
      phase: 'PLAYING',
      chains: nextChains,
      stepIndex: 1,
      stepType: 'DRAW',
      stepDeadline: Date.now() + state.settings.drawSeconds * 1000,
      stepSubmissions: {},
    };
  }

  // More steps left?
  if (state.stepIndex < state.totalSteps) {
    const nextStepIndex = state.stepIndex + 1;
    const nextStepType = nextStepIndex % 2 === 1 ? 'DRAW' : 'GUESS';
    const durationSec = nextStepType === 'DRAW' ? state.settings.drawSeconds : GUESS_SECONDS;
    return {
      ...state,
      chains: nextChains,
      stepIndex: nextStepIndex,
      stepType: nextStepType,
      stepDeadline: Date.now() + durationSec * 1000,
      stepSubmissions: {},
    };
  }

  // All steps complete -> REVEAL!
  return {
    ...state,
    phase: 'REVEAL',
    chains: nextChains,
    stepType: null,
    stepDeadline: null,
    stepSubmissions: {},
    revealChainIndex: 0,
    revealEntryIndex: 0,
    reactionCounts: {},
    recentReactions: [],
  };
}

export function revealNextCard(state) {
  if (state.phase !== 'REVEAL' || state.chains.length === 0) return state;
  const currentChain = state.chains[state.revealChainIndex];
  if (!currentChain) return state;

  if (state.revealEntryIndex < currentChain.entries.length - 1) {
    return {
      ...state,
      revealEntryIndex: state.revealEntryIndex + 1,
    };
  }

  if (state.revealChainIndex < state.chains.length - 1) {
    return {
      ...state,
      revealChainIndex: state.revealChainIndex + 1,
      revealEntryIndex: 0,
    };
  }

  return state;
}

export function revealPrevCard(state) {
  if (state.phase !== 'REVEAL' || state.chains.length === 0) return state;
  if (state.revealEntryIndex > 0) {
    return {
      ...state,
      revealEntryIndex: state.revealEntryIndex - 1,
    };
  }
  if (state.revealChainIndex > 0) {
    const prevIdx = state.revealChainIndex - 1;
    return {
      ...state,
      revealChainIndex: prevIdx,
      revealEntryIndex: Math.max(0, state.chains[prevIdx].entries.length - 1),
    };
  }
  return state;
}

export function revealNextChain(state) {
  if (state.phase !== 'REVEAL' || state.chains.length === 0) return state;
  const nextIdx = (state.revealChainIndex + 1) % state.chains.length;
  return {
    ...state,
    revealChainIndex: nextIdx,
    revealEntryIndex: 0,
  };
}

export function revealSelectChain(state, chainIdx) {
  if (state.phase !== 'REVEAL') return state;
  if (chainIdx < 0 || chainIdx >= state.chains.length) return state;
  return {
    ...state,
    revealChainIndex: chainIdx,
    revealEntryIndex: 0,
  };
}

export function addReaction(state, playerId, emoji) {
  if (state.phase !== 'REVEAL') return state;
  if (!REACTION_EMOJIS.includes(emoji)) return state;

  const player = state.players.find((p) => p.id === playerId);
  const chainKey = String(state.revealChainIndex);
  const currentChainCounts = state.reactionCounts[chainKey] || {};
  const nextChainCounts = {
    ...currentChainCounts,
    [emoji]: (currentChainCounts[emoji] || 0) + 1,
  };

  const event = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    emoji,
    playerName: player?.name || '',
    playerColor: player?.color || '#e59f3c',
    ts: Date.now(),
  };

  const recent = [...state.recentReactions, event].slice(-18);

  return {
    ...state,
    reactionCounts: {
      ...state.reactionCounts,
      [chainKey]: nextChainCounts,
    },
    recentReactions: recent,
  };
}

export function resetToLobby(state) {
  return {
    ...state,
    matchId: null,
    phase: 'LOBBY',
    playerOrder: [],
    chains: [],
    stepIndex: 0,
    totalSteps: 0,
    stepType: null,
    stepDeadline: null,
    stepSubmissions: {},
    revealChainIndex: 0,
    revealEntryIndex: 0,
    reactionCounts: {},
    recentReactions: [],
  };
}

export function getPlayerById(state, playerId) {
  return state.players.find((p) => p.id === playerId) || null;
}

// Spoiler-free personalized view sent to each phone over Firebase RTDB
export function getPlayerView(state, playerId) {
  const me = getPlayerById(state, playerId);
  const doneCount = Object.keys(state.stepSubmissions || {}).length;
  const totalParticipants = state.playerOrder.length || state.players.length;

  const base = {
    roomCode: state.roomCode,
    phase: state.phase,
    playerCount: state.players.length,
    me: me ? { id: me.id, name: me.name, color: me.color } : null,
    settings: state.settings,
  };

  if (state.phase === 'LOBBY') {
    return base;
  }

  if (state.phase === 'WRITE_PROMPT' || state.phase === 'PLAYING') {
    const participating = state.playerOrder.includes(playerId);
    const submitted = Boolean(state.stepSubmissions[playerId]);
    let task = null;

    if (participating && state.phase === 'PLAYING') {
      const chainIdx = getAssignedChainIndex(state, playerId);
      const chain = state.chains[chainIdx];
      if (chain && chain.entries.length > 0) {
        const lastEntry = chain.entries[chain.entries.length - 1];
        task = {
          type: lastEntry.type,
          text: lastEntry.text || null,
          imageData: lastEntry.imageData || null,
          skipped: Boolean(lastEntry.skipped),
        };
      }
    }

    return {
      ...base,
      participating,
      submitted,
      stepIndex: state.stepIndex,
      totalSteps: state.totalSteps,
      stepType: state.stepType,
      stepDeadline: state.stepDeadline,
      doneCount,
      totalParticipants,
      task,
    };
  }

  if (state.phase === 'REVEAL') {
    const chain = state.chains[state.revealChainIndex];
    const owner = chain ? getPlayerById(state, chain.ownerId) : null;
    return {
      ...base,
      revealChainIndex: state.revealChainIndex,
      totalChains: state.chains.length,
      revealEntryIndex: state.revealEntryIndex,
      totalEntries: chain ? chain.entries.length : 0,
      currentChainOwnerName: owner?.name || '',
      isRandomMode: state.settings.mode === 'random',
      reactionCounts: state.reactionCounts[String(state.revealChainIndex)] || {},
    };
  }

  return base;
}
