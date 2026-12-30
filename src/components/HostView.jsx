import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import QRCode from 'qrcode';
import {
  Palette,
  Users,
  Play,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Sparkles,
  Pencil,
  MessageSquare,
  X,
  FastForward,
} from 'lucide-react';
import { HostNetwork, generateRoomCode } from '../net/hostNet';
import { loadLobbyLaunchSettings } from '../net/lobbyHandoff';
import {
  createInitialState,
  updateSettings,
  addOrUpdatePlayer,
  setPlayerDisconnected,
  removePlayer,
  startGame,
  submitPlayerStep,
  advanceStep,
  revealNextCard,
  revealPrevCard,
  revealNextChain,
  revealSelectChain,
  addReaction,
  resetToLobby,
  getPlayerById,
  getPlayerView,
  REACTION_EMOJIS,
} from '../game/engine';
import { t } from '../i18n';

const DRAW_TIMER_OPTIONS = [45, 60, 90, 120];

export default function HostView({ initialRoomCode, isEmbedded, lang, onLangChange, onBack }) {
  const [roomCode] = useState(() => (initialRoomCode || generateRoomCode()).toUpperCase());
  const [gameState, setGameState] = useState(() => createInitialState(roomCode));
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [returningToLobby, setReturningToLobby] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const netRef = useRef(null);
  const langRef = useRef(lang);
  const stateRef = useRef(gameState);
  const awardedMatchRef = useRef(null);
  const revealStripRef = useRef(null);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    stateRef.current = gameState;
  }, [gameState]);

  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?room=${roomCode}&lang=${lang}`
      : '';

  // Generate QR Code (standalone mode only)
  useEffect(() => {
    if (!joinUrl || isEmbedded) return;
    QRCode.toDataURL(joinUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#111312', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [joinUrl, isEmbedded]);

  // Load settings from lobby handoff if available
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const autoStartedRef = useRef(false);
  const expectedPlayers = useMemo(() => {
    if (typeof window === 'undefined') return 0;
    return Number(new URLSearchParams(window.location.search).get('expected')) || 0;
  }, []);

  useEffect(() => {
    let active = true;
    loadLobbyLaunchSettings(roomCode)
      .then((settings) => {
        if (!active) return;
        if (settings) setGameState((prev) => updateSettings(prev, settings));
        setSettingsLoaded(true);
      })
      .catch(() => {
        if (active) setSettingsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [roomCode]);

  useEffect(() => {
    if (!isEmbedded || !settingsLoaded || autoStartedRef.current || gameState.phase !== 'LOBBY') return undefined;
    const minNeeded = Math.max(2, expectedPlayers);
    if (gameState.players.length < minNeeded) return undefined;
    const timer = setTimeout(() => {
      if (autoStartedRef.current || stateRef.current.phase !== 'LOBBY') return;
      autoStartedRef.current = true;
      setGameState((prev) => startGame(prev, lang));
    }, 850);
    return () => clearTimeout(timer);
  }, [isEmbedded, settingsLoaded, expectedPlayers, gameState.phase, gameState.players.length, lang]);

  // Initialize HostNetwork
  useEffect(() => {
    const net = new HostNetwork({
      roomCode,
      onReady: () => {},
      onError: () => {},
      onPlayerMessage: (playerId, msg) => {
        if (!playerId || !msg) return;
        if (msg.type === 'JOIN') {
          setGameState((prev) =>
            addOrUpdatePlayer(prev, {
              id: playerId,
              name: msg.name,
              color: msg.color,
            })
          );
        } else if (msg.type === 'ACTION') {
          const { action, payload } = msg;
          if (
            action === 'SUBMIT_PROMPT' ||
            action === 'SUBMIT_DRAW' ||
            action === 'SUBMIT_GUESS'
          ) {
            setGameState((prev) => submitPlayerStep(prev, playerId, payload, langRef.current));
          } else if (action === 'REACT') {
            setGameState((prev) => addReaction(prev, playerId, payload?.emoji));
          }
        }
      },
      onPlayerDisconnect: (playerId) => {
        setGameState((prev) => setPlayerDisconnected(prev, playerId));
      },
    });

    netRef.current = net;
    return () => {
      net.destroy();
      netRef.current = null;
    };
  }, [roomCode]);

  // Broadcast personalized spoiler-free view to each player whenever state changes
  useEffect(() => {
    const net = netRef.current;
    if (!net) return;
    for (const p of gameState.players) {
      net.sendToPlayer(p.id, {
        type: 'STATE',
        state: getPlayerView(gameState, p.id),
        ts: Date.now(),
      });
    }
  }, [gameState]);

  // Countdown timer + auto-advance after 1.8s grace period so auto-submitted drafts arrive
  useEffect(() => {
    if (
      (gameState.phase !== 'WRITE_PROMPT' && gameState.phase !== 'PLAYING') ||
      !gameState.stepDeadline
    ) {
      setSecondsLeft(0);
      return;
    }

    const deadline = gameState.stepDeadline;
    const update = () => {
      const now = Date.now();
      const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
      setSecondsLeft(remaining);
      if (now >= deadline + 1800) {
        setGameState((prev) => {
          if (prev.stepDeadline !== deadline) return prev;
          return advanceStep(prev, langRef.current);
        });
      }
    };

    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [gameState.phase, gameState.stepDeadline]);

  // Tick during REVEAL to clean up expired floating reaction bubbles
  useEffect(() => {
    if (gameState.phase !== 'REVEAL') return;
    const id = setInterval(() => setNowTick(Date.now()), 500);
    return () => clearInterval(id);
  }, [gameState.phase]);

  // Keep newest revealed card scrolled into view inside horizontal filmstrip
  useEffect(() => {
    if (gameState.phase !== 'REVEAL' || !revealStripRef.current) return;
    const strip = revealStripRef.current;
    const cards = strip.querySelectorAll('.reveal-card');
    const lastCard = cards[cards.length - 1];
    if (lastCard) {
      lastCard.scrollIntoView({ behavior: 'smooth', inline: 'end', block: 'nearest' });
    }
  }, [gameState.phase, gameState.revealChainIndex, gameState.revealEntryIndex]);

  const emitTrophyPoints = useCallback((st) => {
    if (!st || st.phase !== 'REVEAL' || st.chains.length === 0) return;
    const matchId = st.matchId || `sketchchain-${st.roomCode}-${st.chains[0]?.id || '1'}`;
    if (awardedMatchRef.current === matchId) return;
    awardedMatchRef.current = matchId;

    // Score each participant by reactions on their chain + completed non-skipped contributions
    const reactionScoreByPlayer = {};
    const contributionByPlayer = {};
    for (let idx = 0; idx < st.chains.length; idx++) {
      const ch = st.chains[idx];
      const counts = st.reactionCounts[String(idx)] || {};
      const totalReacts = Object.values(counts).reduce((sum, n) => sum + (Number(n) || 0), 0);
      if (ch.ownerId) {
        reactionScoreByPlayer[ch.ownerId] = (reactionScoreByPlayer[ch.ownerId] || 0) + totalReacts;
      }
      for (const entry of ch.entries) {
        if (entry.authorId && !entry.skipped) {
          contributionByPlayer[entry.authorId] = (contributionByPlayer[entry.authorId] || 0) + 1;
        }
      }
    }

    const participantIds = st.playerOrder.length
      ? st.playerOrder
      : st.players.map((p) => p.id);
    const ranked = participantIds
      .map((pid) => getPlayerById(st, pid))
      .filter(Boolean)
      .sort((a, b) => {
        const ra = reactionScoreByPlayer[a.id] || 0;
        const rb = reactionScoreByPlayer[b.id] || 0;
        if (rb !== ra) return rb - ra;
        const ca = contributionByPlayer[a.id] || 0;
        const cb = contributionByPlayer[b.id] || 0;
        if (cb !== ca) return cb - ca;
        return a.name.localeCompare(b.name);
      });

    const trophyPts = [3, 2, 1];
    const topReacts = ranked[0] ? reactionScoreByPlayer[ranked[0].id] || 0 : 0;
    const topContrib = ranked[0] ? contributionByPlayer[ranked[0].id] || 0 : 0;

    const entries = ranked.slice(0, 3).map((p, idx) => ({
      name: p.name,
      color: p.color,
      points: trophyPts[idx] || 1,
      win:
        idx === 0 ||
        ((reactionScoreByPlayer[p.id] || 0) === topReacts &&
          (contributionByPlayer[p.id] || 0) === topContrib),
    }));

    if (entries.length > 0 && typeof window !== 'undefined' && window.self !== window.top) {
      window.parent.postMessage({ type: 'HARIZ_AWARD_POINTS', matchId, entries }, '*');
    }
  }, []);

  // Award [3, 2, 1] trophy points once per match when reaching the final card of the final chain
  useEffect(() => {
    if (gameState.phase !== 'REVEAL' || gameState.chains.length === 0) return;
    const lastChainIdx = gameState.chains.length - 1;
    const lastChain = gameState.chains[lastChainIdx];
    const atEnd =
      gameState.revealChainIndex === lastChainIdx &&
      lastChain &&
      gameState.revealEntryIndex === lastChain.entries.length - 1;
    if (atEnd) {
      emitTrophyPoints(gameState);
    }
  }, [
    gameState,
    gameState.phase,
    gameState.chains,
    gameState.revealChainIndex,
    gameState.revealEntryIndex,
    emitTrophyPoints,
  ]);

  const handleReturnToLobby = useCallback(async () => {
    if (returningToLobby) return;
    emitTrophyPoints(stateRef.current);
    setReturningToLobby(true);
    const pids = stateRef.current.players.map((p) => p.id);
    if (netRef.current) {
      await netRef.current.returnAllToLobby(pids, langRef.current);
    } else {
      onBack?.();
    }
  }, [returningToLobby, onBack, emitTrophyPoints]);

  const handleKick = (playerId) => {
    netRef.current?.kickPlayer(playerId);
    setGameState((prev) => removePlayer(prev, playerId));
  };

  const handleStart = () => {
    setGameState((prev) => startGame(prev, lang));
  };

  const handleForceNext = () => {
    setGameState((prev) => advanceStep(prev, lang));
  };

  const handlePlayAgain = () => {
    emitTrophyPoints(stateRef.current);
    setGameState((prev) => resetToLobby(prev));
  };

  const renderHeader = () => {
    if (isEmbedded) return null;
    return (
      <header className="host-header">
        <div className="host-brand">
          <div className="host-logo-icon">
            <Palette size={22} />
          </div>
          <div>
            <div className="host-logo-text">SKETCHCHAIN</div>
            <div className="host-room-pill">
              {t(lang, 'roomCode')}: <strong>{roomCode}</strong>
            </div>
          </div>
        </div>

        <div className="host-header-actions">
          <div className="lang-toggle">
            <button
              className={`lang-btn ${lang === 'en' ? 'active' : ''}`}
              onClick={() => onLangChange('en')}
            >
              EN
            </button>
            <button
              className={`lang-btn ${lang === 'fr' ? 'active' : ''}`}
              onClick={() => onLangChange('fr')}
            >
              FR
            </button>
          </div>

          <button
            className="btn btn-ghost btn-sm"
            onClick={handleReturnToLobby}
            disabled={returningToLobby}
          >
            <ArrowLeft size={16} /> {t(lang, 'switchGame')}
          </button>
        </div>
      </header>
    );
  };

  // ================= LOBBY =================
  if (gameState.phase === 'LOBBY') {
    const canStart = gameState.players.length >= 2;

    const playersPanel = (
      <div className="panel players-lobby-panel">
        <div className="panel-title-row">
          <h2>
            <Users size={20} /> {t(lang, 'players')} ({gameState.players.length}/10)
          </h2>
        </div>

        {gameState.players.length === 0 ? (
          <div className="empty-players">{t(lang, 'waitingForPlayers')}</div>
        ) : (
          <div className="players-grid">
            {gameState.players.map((p) => (
              <div
                key={p.id}
                className={`player-chip ${!p.connected ? 'offline' : ''}`}
                style={{ '--p-color': p.color }}
              >
                <span className="player-dot" style={{ backgroundColor: p.color }} />
                <span className="player-chip-name">{p.name}</span>
                {!p.connected && <span className="offline-tag">{t(lang, 'offline')}</span>}
                <button
                  className="kick-btn"
                  onClick={() => handleKick(p.id)}
                  title={t(lang, 'kick')}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );

    const settingsPanel = (
      <div className="panel settings-lobby-panel">
        <div className="panel-title-row">
          <h2>
            <Sparkles size={20} /> {t(lang, 'settings')}
          </h2>
        </div>

        <div className="settings-group">
          <label className="setting-label">{t(lang, 'modeLabel')}</label>
          <div className="segmented-grid">
            <button
              className={`mode-opt ${gameState.settings.mode === 'classic' ? 'active' : ''}`}
              onClick={() => setGameState((prev) => updateSettings(prev, { mode: 'classic' }))}
            >
              <strong>{t(lang, 'modeClassic')}</strong>
              <span>{t(lang, 'modeClassicDesc')}</span>
            </button>
            <button
              className={`mode-opt ${gameState.settings.mode === 'random' ? 'active' : ''}`}
              onClick={() => setGameState((prev) => updateSettings(prev, { mode: 'random' }))}
            >
              <strong>{t(lang, 'modeRandom')}</strong>
              <span>{t(lang, 'modeRandomDesc')}</span>
            </button>
          </div>
        </div>

        <div className="settings-group">
          <label className="setting-label">{t(lang, 'drawTimerLabel')}</label>
          <div className="timer-pills">
            {DRAW_TIMER_OPTIONS.map((sec) => (
              <button
                key={sec}
                className={`pill-opt ${gameState.settings.drawSeconds === sec ? 'active' : ''}`}
                onClick={() =>
                  setGameState((prev) => updateSettings(prev, { drawSeconds: sec }))
                }
              >
                {t(lang, 'seconds', { n: sec })}
              </button>
            ))}
          </div>
        </div>

        <div className="start-area">
          <button
            className="btn btn-primary btn-xl full-width"
            onClick={handleStart}
            disabled={!canStart}
          >
            <Play size={22} /> {t(lang, 'startGame')}
          </button>
          <p className="hint-text">
            {gameState.players.length < 2
              ? t(lang, 'minPlayersHint')
              : gameState.players.length === 2
              ? t(lang, 'bestWith3')
              : ''}
          </p>
        </div>
      </div>
    );

    return (
      <div className="host-shell">
        {renderHeader()}
        {isEmbedded ? (
          <main
            className="host-lobby-grid embedded-lobby-grid"
            style={{ gridTemplateColumns: '1fr', maxWidth: 680, margin: '0 auto', width: '100%' }}
          >
            {playersPanel}
            <div className="start-area">
              <button
                className="btn btn-primary btn-xl full-width"
                onClick={handleStart}
                disabled={!canStart}
              >
                <Play size={22} /> {t(lang, 'startGame')}
              </button>
            </div>
          </main>
        ) : (
          <main className="host-lobby-grid">
            {/* Left: QR + Join Info */}
            <section className="panel qr-panel">
              <div className="room-code-hero">{roomCode}</div>
              {qrDataUrl && (
                <div className="qr-box">
                  <img src={qrDataUrl} alt="Join QR Code" />
                </div>
              )}
              <p className="qr-caption">{t(lang, 'scanToJoin')}</p>
              <div className="join-url-pill">
                {t(lang, 'orVisit')}: <span>{window.location.host}</span>
              </div>
            </section>

            {/* Right: Players + Settings */}
            <section className="lobby-right">
              {playersPanel}
              {settingsPanel}
            </section>
          </main>
        )}
      </div>
    );
  }

  // ================= WRITE_PROMPT / PLAYING =================
  if (gameState.phase === 'WRITE_PROMPT' || gameState.phase === 'PLAYING') {
    const isWrite = gameState.phase === 'WRITE_PROMPT';
    const isDraw = gameState.stepType === 'DRAW';
    const doneCount = Object.keys(gameState.stepSubmissions || {}).length;
    const totalCount = gameState.playerOrder.length;
    const urgent = secondsLeft <= 10;

    return (
      <div className="host-shell">
        {renderHeader()}
        <main className="host-playing">
          <div className="phase-hero">
            <div className="phase-pill">
              {isWrite ? (
                <>
                  <Sparkles size={16} /> {t(lang, 'modeClassic')}
                </>
              ) : (
                <>
                  {isDraw ? <Pencil size={16} /> : <MessageSquare size={16} />}{' '}
                  {t(lang, 'stepCounter', {
                    step: gameState.stepIndex,
                    total: gameState.totalSteps,
                  })}
                </>
              )}
            </div>

            <h1 className="phase-title">
              {isWrite
                ? t(lang, 'writePromptTitle')
                : isDraw
                ? t(lang, 'stepDrawTitle')
                : t(lang, 'stepGuessTitle')}
            </h1>

            {isWrite && <p className="phase-sub">{t(lang, 'writePromptSub')}</p>}

            <div className={`big-timer ${urgent ? 'urgent' : ''}`}>
              <Clock size={26} />
              <span>{secondsLeft}s</span>
            </div>

            <div className="progress-summary">
              {t(lang, 'doneCount', { done: doneCount, total: totalCount })}
            </div>
          </div>

          <div className="status-grid">
            {gameState.playerOrder.map((pid) => {
              const p = getPlayerById(gameState, pid);
              if (!p) return null;
              const isDone = Boolean(gameState.stepSubmissions[pid]);
              const workingLabel = isWrite
                ? t(lang, 'writingStatus')
                : isDraw
                ? t(lang, 'drawingStatus')
                : t(lang, 'guessingStatus');

              return (
                <div
                  key={pid}
                  className={`status-card ${isDone ? 'done' : 'working'}`}
                  style={{ '--p-color': p.color }}
                >
                  <div className="status-avatar" style={{ backgroundColor: p.color }}>
                    {p.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="status-info">
                    <div className="status-name">{p.name}</div>
                    <div className="status-badge">
                      {isDone ? (
                        <>
                          <CheckCircle2 size={16} /> {t(lang, 'submitted')}
                        </>
                      ) : (
                        <>
                          <span className="pulse-dot" /> {workingLabel}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="host-footer-bar">
            <button className="btn btn-secondary" onClick={handleForceNext}>
              <FastForward size={18} /> {t(lang, 'forceNextStep')}
            </button>
          </div>
        </main>
      </div>
    );
  }

  // ================= REVEAL (COMEDY PLAYBACK) =================
  const currentChain = gameState.chains[gameState.revealChainIndex];
  const currentOwner = currentChain ? getPlayerById(gameState, currentChain.ownerId) : null;
  const visibleEntries = currentChain
    ? currentChain.entries.slice(0, gameState.revealEntryIndex + 1)
    : [];
  const currentCounts = gameState.reactionCounts[String(gameState.revealChainIndex)] || {};
  const activeFloats = (gameState.recentReactions || []).filter((r) => nowTick - r.ts < 3500);

  const isAtVeryStart = gameState.revealChainIndex === 0 && gameState.revealEntryIndex === 0;
  const isAtVeryEnd =
    gameState.revealChainIndex === gameState.chains.length - 1 &&
    currentChain &&
    gameState.revealEntryIndex === currentChain.entries.length - 1;

  let drawNum = 0;
  let guessNum = 0;

  return (
    <div className="host-shell reveal-shell">
      {renderHeader()}

      {/* Floating emoji reactions layer */}
      <div className="floating-reactions-layer" aria-hidden="true">
        {activeFloats.map((r, idx) => {
          const leftPct = 10 + ((r.id.charCodeAt(r.id.length - 1) * 17 + idx * 13) % 80);
          return (
            <div key={r.id} className="floating-emoji" style={{ left: `${leftPct}%` }}>
              <span className="floating-emoji-icon">{r.emoji}</span>
              {r.playerName && (
                <span
                  className="floating-emoji-tag"
                  style={{ backgroundColor: r.playerColor }}
                >
                  {r.playerName}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <main className="reveal-main">
        {/* Chain selector tabs */}
        <div className="reveal-top">
          <div className="reveal-heading">
            <span className="reveal-badge">🎬 {t(lang, 'revealTitle')}</span>
            <h1 className="reveal-chain-title">
              {gameState.settings.mode === 'random'
                ? t(lang, 'randomChainTitle', { n: gameState.revealChainIndex + 1 })
                : t(lang, 'chainOf', {
                    name: currentOwner?.name || `#${gameState.revealChainIndex + 1}`,
                  })}
            </h1>
          </div>

          <div className="chain-tabs">
            {gameState.chains.map((ch, idx) => {
              const owner = getPlayerById(gameState, ch.ownerId);
              const label =
                gameState.settings.mode === 'random'
                  ? `#${idx + 1}`
                  : owner?.name || `#${idx + 1}`;
              return (
                <button
                  key={ch.id}
                  className={`chain-tab ${idx === gameState.revealChainIndex ? 'active' : ''}`}
                  style={{ '--p-color': owner?.color || '#e59f3c' }}
                  onClick={() => setGameState((prev) => revealSelectChain(prev, idx))}
                >
                  <span
                    className="player-dot"
                    style={{ backgroundColor: owner?.color || '#e59f3c' }}
                  />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Horizontal Single-Row Scrollable Filmstrip */}
        <div className="reveal-strip" ref={revealStripRef}>
          {visibleEntries.map((entry, idx) => {
            const author = entry.authorId ? getPlayerById(gameState, entry.authorId) : null;
            const isNewest = idx === visibleEntries.length - 1;
            const isLastInChain =
              currentChain && idx === currentChain.entries.length - 1 && entry.type === 'guess';

            let stepLabel = '';
            if (entry.type === 'prompt') {
              stepLabel = entry.isCurated ? t(lang, 'curatedPrompt') : t(lang, 'originalPrompt');
            } else if (entry.type === 'draw') {
              drawNum += 1;
              stepLabel = t(lang, 'drawingStep', { n: drawNum });
            } else if (entry.type === 'guess') {
              guessNum += 1;
              stepLabel = isLastInChain
                ? t(lang, 'finalGuess')
                : t(lang, 'guessStep', { n: guessNum });
            }

            return (
              <div
                key={`${currentChain.id}-${idx}`}
                className={`reveal-card ${entry.type} ${isNewest ? 'newest' : ''}`}
              >
                <div className="reveal-card-header">
                  <span className="reveal-step-label">{stepLabel}</span>
                  {author && (
                    <span
                      className="reveal-author-pill"
                      style={{ backgroundColor: author.color }}
                    >
                      {author.name}
                    </span>
                  )}
                </div>

                {entry.type === 'draw' ? (
                  entry.imageData ? (
                    <div className="reveal-img-wrap">
                      <img src={entry.imageData} alt={stepLabel} />
                    </div>
                  ) : (
                    <div className="reveal-skipped">{t(lang, 'skippedDrawing')}</div>
                  )
                ) : (
                  <div className={`reveal-text-box ${entry.skipped ? 'skipped' : ''}`}>
                    “{entry.skipped ? t(lang, 'skippedGuess') : entry.text}”
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Pinned Bottom Bar: Reactions + Playback Controls */}
        <div className="reveal-bottom-dock">
          <div className="reaction-bar">
            {REACTION_EMOJIS.map((emoji) => (
              <div key={emoji} className="reaction-counter">
                <span className="reaction-emoji">{emoji}</span>
                <span className="reaction-num">{currentCounts[emoji] || 0}</span>
              </div>
            ))}
          </div>

          <div className="reveal-controls">
            <div className="playback-btns">
              <button
                className="btn btn-secondary"
                onClick={() => setGameState((prev) => revealPrevCard(prev))}
                disabled={isAtVeryStart}
              >
                <ChevronLeft size={18} /> {t(lang, 'prevCard')}
              </button>

              <button
                className="btn btn-primary btn-lg"
                onClick={() => setGameState((prev) => revealNextCard(prev))}
                disabled={isAtVeryEnd}
              >
                {t(lang, 'nextCard')} <ChevronRight size={20} />
              </button>

              {gameState.chains.length > 1 && (
                <button
                  className="btn btn-secondary"
                  onClick={() => setGameState((prev) => revealNextChain(prev))}
                >
                  <SkipForward size={18} /> {t(lang, 'nextChain')}
                </button>
              )}
            </div>

            <div className="end-btns">
              <button className="btn btn-mint" onClick={handlePlayAgain}>
                <RotateCcw size={18} /> {t(lang, 'playAgain')}
              </button>
              {!isEmbedded && (
                <button
                  className="btn btn-ghost"
                  onClick={handleReturnToLobby}
                  disabled={returningToLobby}
                >
                  <ArrowLeft size={18} /> {t(lang, 'switchGame')}
                </button>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
