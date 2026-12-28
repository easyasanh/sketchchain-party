import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Palette,
  Dices,
  Send,
  Clock,
  CheckCircle2,
  Wifi,
  WifiOff,
  RefreshCw,
  LogOut,
  Sparkles,
} from 'lucide-react';
import {
  ClientNetwork,
  generatePlayerId,
  loadSession,
  clearSession,
} from '../net/clientNet';
import { LOBBY_URL } from '../net/lobbyHandoff';
import { PLAYER_COLORS, REACTION_EMOJIS } from '../game/engine';
import { getRandomPrompt } from '../data/prompts';
import DrawingCanvas from './DrawingCanvas';
import { t } from '../i18n';

export default function PlayerView({
  initialRoomCode,
  initialPid,
  initialName,
  initialColor,
  fromLobby,
  isEmbedded,
  lang,
  onLangChange,
  onBack,
}) {
  const saved = useRef(loadSession()).current;

  const [roomCode, setRoomCode] = useState(
    () => (initialRoomCode || saved?.roomCode || '').toUpperCase().trim()
  );
  const [name, setName] = useState(() => initialName || saved?.name || '');
  const [color, setColor] = useState(
    () =>
      initialColor ||
      saved?.color ||
      PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)]
  );
  const [playerId] = useState(() => initialPid || saved?.playerId || generatePlayerId());

  const [joined, setJoined] = useState(() =>
    Boolean(initialRoomCode && (initialName || (fromLobby && saved?.name)))
  );
  const [connStatus, setConnStatus] = useState('idle');
  const [viewState, setViewState] = useState(null);
  const [kicked, setKicked] = useState(false);

  // Step inputs
  const [promptInput, setPromptInput] = useState('');
  const [guessInput, setGuessInput] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [autoSubmitKey, setAutoSubmitKey] = useState(0);
  const [lastReactEmoji, setLastReactEmoji] = useState(null);

  const netRef = useRef(null);
  const langRef = useRef(lang);
  const lastStepKeyRef = useRef('');
  const promptInputRef = useRef('');
  const guessInputRef = useRef('');

  promptInputRef.current = promptInput;
  guessInputRef.current = guessInput;

  useEffect(() => {
    langRef.current = lang;
    netRef.current?.setLang(lang);
  }, [lang]);

  // Connect ClientNetwork once joined
  useEffect(() => {
    if (!joined || !roomCode || !name.trim()) return;

    const net = new ClientNetwork({
      roomCode,
      playerId,
      name: name.trim(),
      color,
      lang: langRef.current,
      fromLobby,
      onStatusChange: (status) => setConnStatus(status),
      onState: (nextState) => setViewState(nextState),
      onKicked: () => {
        setKicked(true);
        setJoined(false);
        setViewState(null);
      },
      onReturnLobby: (msg) => {
        if (window.location.search.includes('embed=1') || window.parent !== window) {
          window.parent.postMessage({ type: 'HARIZ_RETURN_LOBBY' }, '*');
          return;
        }
        const base = msg?.lobbyUrl || LOBBY_URL;
        window.location.href = `${base}/?room=${encodeURIComponent(roomCode)}&pid=${encodeURIComponent(playerId)}&name=${encodeURIComponent(name.trim())}&color=${encodeURIComponent(color)}&lang=${encodeURIComponent(langRef.current)}`;
      },
    });

    netRef.current = net;
    return () => {
      net.destroy();
      netRef.current = null;
    };
  }, [joined, roomCode, playerId, name, color, fromLobby]);

  // Reset local input fields whenever step changes
  useEffect(() => {
    if (!viewState) return;
    const stepKey = `${viewState.phase}-${viewState.stepIndex}-${viewState.stepType}`;
    if (stepKey !== lastStepKeyRef.current) {
      lastStepKeyRef.current = stepKey;
      setPromptInput('');
      setGuessInput('');
      setAutoSubmitKey(0);
    }
  }, [viewState?.phase, viewState?.stepIndex, viewState?.stepType]);

  // Live countdown timer + auto-submit canvas or typed text drafts on 0s timeout
  useEffect(() => {
    if (
      !viewState ||
      (viewState.phase !== 'WRITE_PROMPT' && viewState.phase !== 'PLAYING') ||
      !viewState.stepDeadline ||
      viewState.submitted
    ) {
      setSecondsLeft(0);
      return;
    }

    const deadline = viewState.stepDeadline;
    let triggered = false;

    const tick = () => {
      const rem = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem === 0 && !triggered) {
        triggered = true;
        if (viewState.stepType === 'DRAW') {
          setAutoSubmitKey((k) => k + 1);
        } else if (viewState.phase === 'WRITE_PROMPT' || viewState.stepType === 'WRITE_PROMPT') {
          const draft = promptInputRef.current.trim();
          if (draft) {
            netRef.current?.sendAction('SUBMIT_PROMPT', { text: draft });
          }
        } else if (viewState.stepType === 'GUESS') {
          const draft = guessInputRef.current.trim();
          if (draft) {
            netRef.current?.sendAction('SUBMIT_GUESS', { text: draft });
          }
        }
      }
    };

    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [viewState?.phase, viewState?.stepDeadline, viewState?.submitted, viewState?.stepType]);

  const handleJoinSubmit = (e) => {
    e.preventDefault();
    if (roomCode.trim().length < 4 || !name.trim()) return;
    setKicked(false);
    setJoined(true);
  };

  const handleLeave = () => {
    netRef.current?.destroy();
    clearSession();
    setJoined(false);
    setViewState(null);
    setConnStatus('idle');
    onBack?.();
  };

  const handleSubmitPrompt = (e) => {
    e.preventDefault();
    const text = promptInput.trim();
    if (!text) return;
    netRef.current?.sendAction('SUBMIT_PROMPT', { text });
  };

  const handleSubmitDrawing = useCallback((imageData, meta = {}) => {
    if (!imageData || meta?.skipped) {
      netRef.current?.sendAction('SUBMIT_DRAW', { imageData: null, skipped: true });
      return;
    }
    netRef.current?.sendAction('SUBMIT_DRAW', { imageData, skipped: false });
  }, []);

  const handleSubmitGuess = (e) => {
    e.preventDefault();
    const text = guessInput.trim();
    if (!text) return;
    netRef.current?.sendAction('SUBMIT_GUESS', { text });
  };

  const handleReact = (emoji) => {
    netRef.current?.sendAction('REACT', { emoji });
    setLastReactEmoji(`${emoji}-${Date.now()}`);
  };

  const renderTopBar = () => {
    if (isEmbedded) return null;
    return (
      <header className="phone-header">
        <div className="phone-brand">
          <span className="player-dot" style={{ backgroundColor: color }} />
          <strong>SKETCHCHAIN</strong>
          {joined && roomCode && <span className="phone-room-tag">{roomCode}</span>}
        </div>

        <div className="phone-header-right">
          <div className="lang-toggle compact">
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

          {joined && (
            <button className="icon-btn" onClick={handleLeave} title={t(lang, 'leave')}>
              <LogOut size={16} />
            </button>
          )}
        </div>
      </header>
    );
  };

  // ================= JOIN FORM =================
  if (!joined) {
    return (
      <div className="phone-shell">
        {renderTopBar()}
        <main className="phone-center">
          <div className="phone-card">
            <div className="phone-card-icon">
              <Palette size={28} />
            </div>
            <h1>{t(lang, 'joinRoom')}</h1>

            {kicked && <div className="alert-banner">{t(lang, 'kickedMsg')}</div>}

            <form onSubmit={handleJoinSubmit} className="join-form">
              <label className="field-label">
                {t(lang, 'enterCode')}
                <input
                  type="text"
                  maxLength={4}
                  value={roomCode}
                  onChange={(e) =>
                    setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  className="text-input code-input"
                  autoComplete="off"
                  required
                />
              </label>

              <label className="field-label">
                {t(lang, 'yourName')}
                <input
                  type="text"
                  maxLength={18}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="text-input"
                  autoComplete="off"
                  required
                />
              </label>

              <div className="field-label">
                {t(lang, 'pickColor')}
                <div className="color-picker-grid">
                  {PLAYER_COLORS.slice(0, 8).map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`color-dot-btn ${color === c ? 'active' : ''}`}
                      style={{ backgroundColor: c }}
                      onClick={() => setColor(c)}
                    />
                  ))}
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-lg full-width"
                disabled={roomCode.trim().length < 4 || !name.trim()}
              >
                {t(lang, 'joinBtn')}
              </button>

              {!isEmbedded && (
                <button type="button" className="btn btn-ghost full-width" onClick={onBack}>
                  {t(lang, 'back')}
                </button>
              )}
            </form>
          </div>
        </main>
      </div>
    );
  }

  // ================= CONNECTION STATES =================
  if (connStatus === 'not_found') {
    return (
      <div className="phone-shell">
        {renderTopBar()}
        <main className="phone-center">
          <div className="phone-card center-text">
            <WifiOff size={40} className="muted-icon" />
            <h2>{t(lang, 'roomNotFound')}</h2>
            <div className="stack-btns">
              <button
                className="btn btn-primary full-width"
                onClick={() => netRef.current?.reconnect()}
              >
                <RefreshCw size={18} /> {t(lang, 'tryAgain')}
              </button>
              {!isEmbedded && (
                <button className="btn btn-ghost full-width" onClick={() => setJoined(false)}>
                  {t(lang, 'back')}
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!viewState || connStatus === 'connecting') {
    return (
      <div className="phone-shell">
        {renderTopBar()}
        <main className="phone-center">
          <div className="phone-card center-text">
            <div className="spinner" />
            <h2>{t(lang, 'connecting')}</h2>
            {!isEmbedded && (
              <p className="muted-text">
                {t(lang, 'roomCode')}: <strong>{roomCode}</strong>
              </p>
            )}
          </div>
        </main>
      </div>
    );
  }

  // ================= LOBBY =================
  if (viewState.phase === 'LOBBY') {
    return (
      <div className="phone-shell">
        {renderTopBar()}
        <main className="phone-center">
          <div className="phone-card center-text">
            <div className="big-avatar" style={{ backgroundColor: color }}>
              {name.trim().slice(0, 1).toUpperCase()}
            </div>
            <h1>{t(lang, 'inLobbyTitle')}</h1>
            <p className="muted-text">{t(lang, 'inLobbySub')}</p>
            <div className="lobby-count-pill">
              <Wifi size={15} /> {t(lang, 'playersInRoom', { n: viewState.playerCount })}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ================= WRITE_PROMPT / PLAYING =================
  if (viewState.phase === 'WRITE_PROMPT' || viewState.phase === 'PLAYING') {
    if (viewState.submitted || !viewState.participating) {
      return (
        <div className="phone-shell">
          {renderTopBar()}
          <main className="phone-center">
            <div className="phone-card center-text">
              <CheckCircle2 size={54} className="mint-icon" />
              <h1>{t(lang, 'waitingOthersTitle')}</h1>
              <p className="muted-text">{t(lang, 'waitingOthersSub')}</p>
              <div className="lobby-count-pill">
                {t(lang, 'doneCount', {
                  done: viewState.doneCount,
                  total: viewState.totalParticipants,
                })}
              </div>
            </div>
          </main>
        </div>
      );
    }

    const urgent = secondsLeft <= 10;

    // Step: WRITE_PROMPT
    if (viewState.phase === 'WRITE_PROMPT') {
      return (
        <div className="phone-shell">
          {renderTopBar()}
          <main className="phone-game-main">
            <div className="phone-step-bar">
              <span className="step-tag">
                <Sparkles size={14} /> {t(lang, 'originalPrompt')}
              </span>
              <span className={`phone-timer ${urgent ? 'urgent' : ''}`}>
                <Clock size={15} /> {secondsLeft}s
              </span>
            </div>

            <form onSubmit={handleSubmitPrompt} className="phone-card">
              <label className="field-label">
                {t(lang, 'yourPromptLabel')}
                <textarea
                  rows={3}
                  maxLength={120}
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  className="text-input prompt-textarea"
                  autoFocus
                />
              </label>

              <button
                type="button"
                className="btn btn-secondary full-width"
                onClick={() => setPromptInput(getRandomPrompt(lang, [promptInput]))}
              >
                <Dices size={18} /> {t(lang, 'randomIdea')}
              </button>

              <button
                type="submit"
                className="btn btn-primary btn-lg full-width"
                disabled={!promptInput.trim()}
              >
                <Send size={18} /> {t(lang, 'submitPrompt')}
              </button>
            </form>
          </main>
        </div>
      );
    }

    // Step: DRAW
    if (viewState.stepType === 'DRAW') {
      const promptText = viewState.task?.text || '???';
      return (
        <div className="phone-shell">
          {renderTopBar()}
          <main className="phone-game-main draw-mode">
            <div className="phone-step-bar">
              <span className="step-tag">
                {t(lang, 'stepCounter', {
                  step: viewState.stepIndex,
                  total: viewState.totalSteps,
                })}
              </span>
              <span className={`phone-timer ${urgent ? 'urgent' : ''}`}>
                <Clock size={15} /> {secondsLeft}s
              </span>
            </div>

            <div className="prompt-banner">
              <span className="prompt-banner-label">{t(lang, 'drawThisPrompt')}</span>
              <strong className="prompt-banner-text">“{promptText}”</strong>
            </div>

            <DrawingCanvas
              key={`draw-${viewState.stepIndex}`}
              lang={lang}
              onSubmit={handleSubmitDrawing}
              autoSubmitKey={autoSubmitKey}
              disabled={viewState.submitted}
            />
          </main>
        </div>
      );
    }

    // Step: GUESS
    return (
      <div className="phone-shell">
        {renderTopBar()}
        <main className="phone-game-main">
          <div className="phone-step-bar">
            <span className="step-tag">
              {t(lang, 'stepCounter', {
                step: viewState.stepIndex,
                total: viewState.totalSteps,
              })}
            </span>
            <span className={`phone-timer ${urgent ? 'urgent' : ''}`}>
              <Clock size={15} /> {secondsLeft}s
            </span>
          </div>

          <div className="phone-card">
            <div className="guess-img-frame">
              {viewState.task?.imageData ? (
                <img src={viewState.task.imageData} alt="Drawing to guess" />
              ) : (
                <div className="blank-canvas-msg">{t(lang, 'blankCanvasHint')}</div>
              )}
            </div>

            <form onSubmit={handleSubmitGuess} className="join-form">
              <label className="field-label">
                {t(lang, 'guessThisDrawing')}
                <input
                  type="text"
                  maxLength={120}
                  value={guessInput}
                  onChange={(e) => setGuessInput(e.target.value)}
                  className="text-input"
                  autoComplete="off"
                  autoFocus
                />
              </label>

              <button
                type="submit"
                className="btn btn-primary btn-lg full-width"
                disabled={!guessInput.trim()}
              >
                <Send size={18} /> {t(lang, 'submitGuess')}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // ================= REVEAL =================
  const showingName = viewState.isRandomMode
    ? t(lang, 'randomChainTitle', { n: (viewState.revealChainIndex || 0) + 1 })
    : viewState.currentChainOwnerName
    ? t(lang, 'chainOf', { name: viewState.currentChainOwnerName })
    : '';

  return (
    <div className="phone-shell">
      {renderTopBar()}
      <main className="phone-center">
        <div className="phone-card center-text">
          <div className="reveal-phone-badge">🎬 {t(lang, 'revealTitle')}</div>
          <h1>{t(lang, 'revealPhoneTitle')}</h1>
          {showingName && (
            <p className="now-showing-pill">{t(lang, 'nowShowing', { name: showingName })}</p>
          )}
          <p className="muted-text">{t(lang, 'revealPhoneSub')}</p>

          <div className="reaction-pad">
            {REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className={`react-btn ${lastReactEmoji?.startsWith(emoji) ? 'popped' : ''}`}
                onClick={() => handleReact(emoji)}
              >
                <span className="react-btn-emoji">{emoji}</span>
                <span className="react-btn-count">
                  {viewState.reactionCounts?.[emoji] || 0}
                </span>
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
