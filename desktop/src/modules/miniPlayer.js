/**
 * MiaMusica Desktop — Always-on-Top Floating Retro-LP Mini-Player Widget
 * Styled after the miamusica.io Hi-Fi Studio card with animated synth bars,
 * dual VU meters, spinning LP, and live Play/Pause state sync.
 */

const { BrowserWindow } = require('electron');

let miniWindow = null;
let syncTimer = null;

function buildMiniHtml() {
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; user-select: none; margin: 0; padding: 0; }
  body {
    background: linear-gradient(155deg, rgba(22, 12, 42, 0.96), rgba(10, 5, 20, 0.98));
    color: #f4f4f5;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif;
    border: 1.5px solid rgba(34, 211, 238, 0.48);
    border-radius: 18px;
    height: 100vh;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 10px 13px 9px;
    -webkit-app-region: drag;
    overflow: hidden;
    box-shadow: inset 0 0 22px rgba(34, 211, 238, 0.10);
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .left { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
  .lp {
    width: 38px; height: 38px; border-radius: 50%;
    background: radial-gradient(circle at center, #0a0512 0 11%, #ec4899 12% 28%, #18181b 29% 33%, #09090b 34% 100%);
    border: 1.5px solid #22d3ee;
    box-shadow: 0 0 12px rgba(34, 211, 238, 0.35);
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
    animation: spin 4.5s linear infinite;
  }
  body.paused .lp { animation-play-state: paused; opacity: 0.78; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

  .meta { min-width: 0; flex: 1; }
  .title {
    font-size: 12px; font-weight: 800; color: #f8fafc;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sub {
    font-size: 10px; color: #94a3b8;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    margin-top: 1px;
  }

  .btns { display: flex; align-items: center; gap: 5px; -webkit-app-region: no-drag; }
  button {
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(255, 255, 255, 0.07);
    color: #fff;
    border-radius: 999px;
    width: 27px; height: 27px;
    font-size: 11px;
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    transition: background 0.15s ease, transform 0.12s ease;
  }
  button:hover { background: rgba(255, 255, 255, 0.18); }
  button:active { transform: scale(0.94); }
  button.play {
    width: 31px; height: 31px;
    background: #22d3ee;
    color: #06030d;
    border-color: transparent;
    font-weight: 900;
    box-shadow: 0 0 12px rgba(34, 211, 238, 0.45);
  }
  button.play:hover { background: #67e8f9; }
  button.rate { width: 25px; height: 25px; font-size: 11px; color: #94a3b8; }
  button.rate.liked { color: #22d3ee; background: rgba(34, 211, 238, 0.18); border-color: rgba(34, 211, 238, 0.55); }
  button.rate.fav { color: #f472b6; background: rgba(236, 72, 153, 0.22); border-color: rgba(244, 114, 182, 0.6); }
  button.rate.hidden { display: none; }
  button.close { width: 22px; height: 22px; font-size: 10px; opacity: 0.7; }
  button.close:hover { background: #db2777; opacity: 1; }

  /* Animated Synth Waveform Bars */
  .waveform {
    display: flex;
    align-items: flex-end;
    gap: 2.5px;
    height: 30px;
    padding: 2px 0;
  }
  .bar {
    flex: 1;
    min-height: 4px;
    border-radius: 2px;
    background: linear-gradient(180deg, #22d3ee, #a855f7 58%, #ec4899);
    transition: height 0.16s ease, opacity 0.2s ease;
  }
  .bar.dim { opacity: 0.28; }

  /* Dual VU Meters */
  .vu-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .vu-row {
    display: flex;
    align-items: center;
    gap: 5px;
    flex: 1;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 9px;
    color: #94a3b8;
  }
  .vu-track {
    flex: 1;
    height: 4.5px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }
  .vu-fill {
    height: 100%;
    width: 14%;
    border-radius: 999px;
    background: linear-gradient(90deg, #10b981, #f59e0b 75%, #ef4444);
    transition: width 0.15s ease;
  }
</style>
</head>
<body class="paused">
  <div class="top">
    <div class="left">
      <div class="lp"></div>
      <div class="meta">
        <div class="title" id="t">MiaMusica Mini-Player</div>
        <div class="sub" id="a">Bereit zum Abspielen</div>
      </div>
    </div>
    <div class="btns">
      <button class="rate hidden" id="likeBtn" onclick="sendCmd('like')" title="Song liken">👍</button>
      <button class="rate hidden" id="favBtn" onclick="sendCmd('favorite')" title="Zu Favoriten hinzufügen">♥</button>
      <button onclick="sendCmd('prev')" title="Zurück">⏮</button>
      <button class="play" id="playBtn" onclick="sendCmd('toggle')" title="Play / Pause">▶</button>
      <button onclick="sendCmd('next')" title="Weiter">⏭</button>
      <button class="close" onclick="sendCmd('close')" title="Schliessen">✕</button>
    </div>
  </div>

  <div class="waveform" id="waveform"></div>

  <div class="vu-wrap">
    <div class="vu-row">
      <span>L</span>
      <div class="vu-track"><div class="vu-fill" id="vuL"></div></div>
    </div>
    <div class="vu-row">
      <span>R</span>
      <div class="vu-track"><div class="vu-fill" id="vuR"></div></div>
    </div>
  </div>

  <script>
    (function () {
      const barCount = 28;
      const waveform = document.getElementById('waveform');
      const playBtn = document.getElementById('playBtn');
      const likeBtn = document.getElementById('likeBtn');
      const favBtn = document.getElementById('favBtn');
      const titleEl = document.getElementById('t');
      const artistEl = document.getElementById('a');
      const vuL = document.getElementById('vuL');
      const vuR = document.getElementById('vuR');
      const bars = [];

      let playing = false;
      let isLiked = false;
      let isFavorite = false;
      let playhead = 10;

      function applyRatingState(nextLiked, nextFav, canRate) {
        isLiked = Boolean(nextLiked);
        isFavorite = Boolean(nextFav);
        const show = Boolean(canRate);
        likeBtn.classList.toggle('hidden', !show);
        favBtn.classList.toggle('hidden', !show);
        likeBtn.classList.toggle('liked', isLiked);
        favBtn.classList.toggle('fav', isFavorite);
        likeBtn.title = isLiked ? 'Like entfernen' : 'Song liken';
        favBtn.title = isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen';
      }

      for (let i = 0; i < barCount; i++) {
        const b = document.createElement('div');
        b.className = 'bar dim';
        b.style.height = (5 + Math.round(Math.abs(Math.sin(i * 0.5)) * 10)) + 'px';
        waveform.appendChild(b);
        bars.push(b);
      }

      function applyPlayingState(nextPlaying) {
        playing = Boolean(nextPlaying);
        document.body.classList.toggle('paused', !playing);
        playBtn.textContent = playing ? '❚❚' : '▶';
        if (!playing) {
          vuL.style.width = '8%';
          vuR.style.width = '8%';
          bars.forEach((b, i) => {
            b.style.height = (5 + Math.round(Math.abs(Math.sin(i * 0.5)) * 9)) + 'px';
            b.classList.add('dim');
          });
        }
      }

      window.sendCmd = function (action) {
        if (action === 'toggle') {
          applyPlayingState(!playing);
        } else if (action === 'like') {
          const nextLiked = !isLiked;
          applyRatingState(nextLiked, nextLiked ? isFavorite : false, true);
        } else if (action === 'favorite') {
          const nextFav = !isFavorite;
          applyRatingState(nextFav ? true : isLiked, nextFav, true);
        }
        if (window.miamusicaMini && window.miamusicaMini.cmd) {
          window.miamusicaMini.cmd(action);
        }
      };

      if (window.miamusicaMini && window.miamusicaMini.onState) {
        window.miamusicaMini.onState(function (st) {
          if (!st) return;
          if (st.title) titleEl.textContent = st.title;
          if (st.artist) artistEl.textContent = st.artist;
          if (typeof st.isPlaying === 'boolean') {
            applyPlayingState(st.isPlaying);
          }
          if (typeof st.canRate === 'boolean') {
            applyRatingState(st.isLiked, st.isFavorite, st.canRate);
          }
        });
      }

      setInterval(function () {
        if (!playing) return;
        playhead = (playhead + 1) % barCount;
        bars.forEach(function (b, i) {
          const wave = Math.abs(Math.sin((i + playhead * 0.65) * 0.45));
          const jitter = Math.random() * 10;
          b.style.height = Math.min(28, Math.max(5, Math.round(6 + wave * 15 + jitter))) + 'px';
          b.classList.toggle('dim', i > playhead);
        });
        vuL.style.width = (28 + Math.round(Math.random() * 64)) + '%';
        vuR.style.width = (24 + Math.round(Math.random() * 68)) + '%';
      }, 180);
    })();
  </script>
</body>
</html>`;
}

function startStateSync(mainWindow) {
  stopStateSync();
  syncTimer = setInterval(async () => {
    if (!miniWindow || miniWindow.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) {
      stopStateSync();
      return;
    }
    try {
      const state = await mainWindow.webContents.executeJavaScript(`
        (function() {
          var live = window.__miamusicaMiniState;
          if (live && typeof live === 'object') {
            return {
              isPlaying: Boolean(live.isPlaying),
              title: live.title || '',
              artist: live.artist || '',
              isLiked: Boolean(live.isLiked),
              isFavorite: Boolean(live.isFavorite),
              canRate: Boolean(live.canRate)
            };
          }
          var pauseBtn = document.querySelector('button[title="Pause"]');
          var isPlaying = Boolean(pauseBtn);
          var raw = localStorage.getItem('miamusica_player_state') || localStorage.getItem('miamusica-player-storage');
          var title = '';
          var artist = '';
          if (raw) {
            try {
              var parsed = JSON.parse(raw);
              var cur = parsed && parsed.state && parsed.state.currentTrack;
              if (cur) {
                title = cur.title || '';
                artist = cur.artist || '';
              }
            } catch (e) {}
          }
          return { isPlaying: isPlaying, title: title, artist: artist, isLiked: false, isFavorite: false, canRate: false };
        })();
      `);
      if (miniWindow && !miniWindow.isDestroyed() && state) {
        miniWindow.webContents.send('mini-player-state', state);
      }
    } catch {
      // ignore transient eval errors
    }
  }, 900);
}

function stopStateSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}

function toggleMiniPlayer(mainWindow, preloadPath) {
  if (miniWindow && !miniWindow.isDestroyed()) {
    stopStateSync();
    miniWindow.close();
    miniWindow = null;
    return { open: false };
  }

  miniWindow = new BrowserWindow({
    width: 416,
    height: 118,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  miniWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(buildMiniHtml())}`);
  miniWindow.webContents.once('did-finish-load', () => {
    startStateSync(mainWindow);
  });
  miniWindow.on('closed', () => {
    stopStateSync();
    miniWindow = null;
  });

  return { open: true };
}

function closeMiniPlayer() {
  stopStateSync();
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.close();
    miniWindow = null;
  }
}

module.exports = {
  toggleMiniPlayer,
  closeMiniPlayer,
};
