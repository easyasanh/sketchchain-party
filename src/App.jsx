import React, { useState, useEffect, useMemo } from 'react';
import { Monitor, Smartphone, Palette } from 'lucide-react';
import HostView from './components/HostView';
import PlayerView from './components/PlayerView';
import { getInitialLang, saveLang, LOBBY_URL } from './net/lobbyHandoff';
import { t } from './i18n';

function getUrlParams() {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  return {
    host: params.get('host') === '1',
    room: (params.get('room') || '').toUpperCase().trim(),
    pid: params.get('pid') || '',
    name: params.get('name') || '',
    color: params.get('color') || '',
    fromLobby: params.get('from') === 'lobby',
    embed: params.get('embed') === '1',
  };
}

export default function App() {
  const initial = useMemo(() => getUrlParams(), []);
  const [lang, setLang] = useState(getInitialLang);
  const [role, setRole] = useState(() => {
    if (initial.host) return 'host';
    if (initial.room) return 'player';
    return 'landing';
  });

  useEffect(() => {
    if (initial.embed) {
      document.documentElement.classList.add('is-embedded');
    }
  }, [initial.embed]);

  useEffect(() => {
    const onMsg = (e) => {
      if (e.data?.type === 'HARIZ_SET_LANG' && (e.data.lang === 'en' || e.data.lang === 'fr')) {
        setLang(e.data.lang);
        saveLang(e.data.lang);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const handleLangChange = (next) => {
    setLang(next);
    saveLang(next);
  };

  if (role === 'host') {
    return (
      <HostView
        initialRoomCode={initial.room}
        isEmbedded={initial.embed}
        lang={lang}
        onLangChange={handleLangChange}
        onBack={() => {
          if (window.self !== window.top) {
            window.parent.postMessage({ type: 'HARIZ_RETURN_LOBBY' }, '*');
            return;
          }
          if (initial.fromLobby) {
            window.location.href = `${LOBBY_URL}/?host=1&room=${encodeURIComponent(initial.room)}&lang=${encodeURIComponent(lang)}`;
            return;
          }
          setRole('landing');
        }}
      />
    );
  }

  if (role === 'player') {
    return (
      <PlayerView
        initialRoomCode={initial.room}
        initialPid={initial.pid}
        initialName={initial.name}
        initialColor={initial.color}
        fromLobby={initial.fromLobby}
        isEmbedded={initial.embed}
        lang={lang}
        onLangChange={handleLangChange}
        onBack={() => {
          if (window.self !== window.top) {
            window.parent.postMessage({ type: 'HARIZ_RETURN_LOBBY' }, '*');
            return;
          }
          if (window.location.search) {
            window.history.replaceState({}, '', window.location.pathname);
          }
          setRole('landing');
        }}
      />
    );
  }

  return (
    <div className="landing" style={{ position: 'relative' }}>
      <div className="landing-lang">
        <div className="lang-toggle">
          <button
            className={`lang-btn ${lang === 'en' ? 'active' : ''}`}
            onClick={() => handleLangChange('en')}
          >
            EN
          </button>
          <button
            className={`lang-btn ${lang === 'fr' ? 'active' : ''}`}
            onClick={() => handleLangChange('fr')}
          >
            FR
          </button>
        </div>
      </div>

      <div className="brand-badge">
        <Palette size={15} /> {t(lang, 'badge')}
      </div>
      <h1 className="landing-title">SKETCHCHAIN</h1>
      <p className="landing-sub">{t(lang, 'landingSub')}</p>

      <div className="landing-cards">
        <button className="mode-card" onClick={() => setRole('host')}>
          <div className="mode-icon">
            <Monitor size={26} />
          </div>
          <h2>{t(lang, 'hostTitle')}</h2>
          <p>{t(lang, 'hostDesc')}</p>
        </button>

        <button className="mode-card secondary" onClick={() => setRole('player')}>
          <div className="mode-icon">
            <Smartphone size={26} />
          </div>
          <h2>{t(lang, 'joinTitle')}</h2>
          <p>{t(lang, 'joinDesc')}</p>
        </button>
      </div>

      <div className="landing-footer">
        <a href={LOBBY_URL}>{t(lang, 'backToHub')}</a>
      </div>
    </div>
  );
}
