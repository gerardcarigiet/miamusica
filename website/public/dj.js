(function () {
  'use strict';

  const KB_URL = '/dj-kb.json';
  let kb = null;
  let kbLoading = null;
  let isOpen = false;
  let initialized = false;
  let lastUserQuery = '';
  let lastTopicLabel = '';
  let typingEl = null;

  function track(eventName, data) {
    try {
      if (window.umami && typeof window.umami.track === 'function') {
        window.umami.track(eventName, data);
      }
    } catch (_) {
      // Ignore analytics errors
    }
  }

  function normalize(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    const al = a.length;
    const bl = b.length;
    if (al === 0) return bl;
    if (bl === 0) return al;
    if (Math.abs(al - bl) > 2) return 99;
    const prev = new Array(bl + 1);
    const curr = new Array(bl + 1);
    for (let j = 0; j <= bl; j++) prev[j] = j;
    for (let i = 1; i <= al; i++) {
      curr[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= bl; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= bl; j++) prev[j] = curr[j];
    }
    return prev[bl];
  }

  function rankIntents(rawQuery) {
    if (!kb || !Array.isArray(kb.intents)) return [];
    const q = normalize(rawQuery);
    if (!q) return [];
    const words = q.split(' ').filter(Boolean);
    const ranked = [];

    for (const intent of kb.intents) {
      let score = 0;
      const wordBest = new Array(words.length).fill(0);
      const keywords = intent.keywords || [];
      for (const kwRaw of keywords) {
        const kw = normalize(kwRaw);
        if (!kw) continue;

        if (kw.includes(' ')) {
          if (q.includes(kw)) {
            score += 8;
          }
          continue;
        }

        const lenBonus = kw.length >= 6 ? 0.4 : 0;
        for (let idx = 0; idx < words.length; idx++) {
          const w = words[idx];
          let s = 0;
          if (w === kw) {
            s = 3 + lenBonus;
          } else if (w.length >= 3 && kw.length >= 4 && (kw.startsWith(w) || (w.length >= 4 && w.startsWith(kw)))) {
            s = w.length === 3 ? 0.9 : 1.6 + lenBonus;
          } else if (w.length >= 4 && kw.length >= 4) {
            const maxDist = kw.length >= 7 ? 2 : 1;
            if (levenshtein(w, kw) <= maxDist) {
              s = 1.5 + lenBonus;
            }
          }
          if (s > wordBest[idx]) wordBest[idx] = s;
        }
      }
      for (const s of wordBest) score += s;

      // Subtle boost if query matches the readable title directly (great for type-ahead)
      if (intent.title) {
        const nt = normalize(intent.title);
        if (q.length >= 3 && nt.includes(q)) score += 2.2;
      }

      if (score > 0) ranked.push({ intent, score });
    }

    ranked.sort((a, b) => b.score - a.score);
    return ranked;
  }

  function matchIntent(rawQuery) {
    const ranked = rankIntents(rawQuery);
    if (ranked.length === 0) return null;
    return ranked[0].score >= 1.5 ? ranked[0].intent : null;
  }

  function getSuggestions(rawQuery, limit, minScore) {
    const q = normalize(rawQuery);
    if (q.length < 2) return [];
    return rankIntents(q)
      .filter((r) => r.score >= (minScore || 0.9) && r.intent.title)
      .slice(0, limit || 3)
      .map((r) => r.intent);
  }

  // Safely formats trusted KB markdown (**bold**, *italic*, `code`, \n) without innerHTML
  function appendFormattedText(container, text) {
    const lines = String(text || '').split('\n');
    lines.forEach((line, lineIdx) => {
      if (lineIdx > 0) container.appendChild(document.createElement('br'));
      const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
      let lastIndex = 0;
      let match;
      while ((match = pattern.exec(line)) !== null) {
        if (match.index > lastIndex) {
          container.appendChild(document.createTextNode(line.slice(lastIndex, match.index)));
        }
        const token = match[0];
        if (token.startsWith('**')) {
          const el = document.createElement('strong');
          el.textContent = token.slice(2, -2);
          container.appendChild(el);
        } else if (token.startsWith('*')) {
          const el = document.createElement('em');
          el.textContent = token.slice(1, -1);
          container.appendChild(el);
        } else if (token.startsWith('`')) {
          const el = document.createElement('code');
          el.textContent = token.slice(1, -1);
          container.appendChild(el);
        }
        lastIndex = pattern.lastIndex;
      }
      if (lastIndex < line.length) {
        container.appendChild(document.createTextNode(line.slice(lastIndex)));
      }
    });
  }

  function getTimeGreeting() {
    try {
      const h = new Date().getHours();
      if (h >= 5 && h < 11) return 'Bun di & Allegra!';
      if (h >= 18 && h <= 23) return 'Buna saira & Allegra!';
    } catch (_) {
      // Fallback below
    }
    return 'Allegra!';
  }

  function buildMailtoUrl(explicitTopic) {
    const esc = (kb && kb.escalation) || { email: 'allegra@miamusica.io', subjectPrefix: 'MiaMusica Frage: ' };
    const topic = (explicitTopic || lastUserQuery || lastTopicLabel || 'Allgemeine Anfrage')
      .replace(/[^\p{L}\p{N}\s.,!?&/-]/gu, '')
      .trim()
      .slice(0, 60) || 'Allgemeine Anfrage';
    const subject = esc.subjectPrefix + topic;
    const bodyLines = [
      'Allegra MiaMusica-Team,',
      '',
      'meine Frage / mein Anliegen:',
      lastUserQuery ? '> ' + lastUserQuery : (explicitTopic ? '> Thema: ' + topic : '> '),
      '',
      '--- Kurze Angaben (hilft bei der schnellen Antwort) ---',
      '• Nutzung: [ ] Desktop lokal   [ ] Docker / NAS   [ ] Family Cloud',
      '• System / Gerät: ',
      '• MiaMusica-Version (falls bekannt): ',
      '',
      'Vielen Dank!'
    ];
    return 'mailto:' + esc.email
      + '?subject=' + encodeURIComponent(subject)
      + '&body=' + encodeURIComponent(bodyLines.join('\n'));
  }

  // Build DOM
  const root = document.createElement('div');
  root.className = 'dj-root';
  root.setAttribute('data-skin', 'hifi');

  const panel = document.createElement('section');
  panel.className = 'dj-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'DJ Allegra — Jukebox-Guide & Schnellhilfe');
  panel.setAttribute('aria-hidden', 'true');

  // Header
  const header = document.createElement('div');
  header.className = 'dj-header';

  const headerInfo = document.createElement('div');
  headerInfo.className = 'dj-header-info';
  const headerVinyl = document.createElement('dj-allegra');
  headerVinyl.setAttribute('size', '34');
  headerVinyl.setAttribute('aria-hidden', 'true');
  const titleWrap = document.createElement('div');
  const titleEl = document.createElement('h2');
  titleEl.className = 'dj-title';
  titleEl.textContent = 'DJ Allegra';
  const subtitleEl = document.createElement('div');
  subtitleEl.className = 'dj-subtitle';
  const dot = document.createElement('span');
  dot.className = 'dj-dot';
  dot.setAttribute('aria-hidden', 'true');
  const subtitleText = document.createElement('span');
  subtitleText.textContent = 'Jukebox-Guide & Schnellhilfe';
  subtitleEl.appendChild(dot);
  subtitleEl.appendChild(subtitleText);
  titleWrap.appendChild(titleEl);
  titleWrap.appendChild(subtitleEl);
  headerInfo.appendChild(headerVinyl);
  headerInfo.appendChild(titleWrap);

  const headerActions = document.createElement('div');
  headerActions.className = 'dj-header-actions';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'dj-icon-btn';
  resetBtn.title = 'Neu starten';
  resetBtn.setAttribute('aria-label', 'Chat neu starten');
  resetBtn.textContent = '↺';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'dj-icon-btn';
  closeBtn.title = 'Schliessen';
  closeBtn.setAttribute('aria-label', 'Chat schliessen');
  closeBtn.textContent = '✕';

  headerActions.appendChild(resetBtn);
  headerActions.appendChild(closeBtn);
  header.appendChild(headerInfo);
  header.appendChild(headerActions);

  // Mini Now-Playing strip synced with #studioCard
  const nowPlayingEl = document.createElement('div');
  nowPlayingEl.className = 'dj-now-playing';
  nowPlayingEl.hidden = true;
  const npMeta = document.createElement('div');
  npMeta.className = 'dj-np-meta';
  const npNote = document.createElement('span');
  npNote.className = 'dj-np-note';
  npNote.textContent = '♪';
  npNote.setAttribute('aria-hidden', 'true');
  const npTitle = document.createElement('span');
  npTitle.className = 'dj-np-title';
  const npBpm = document.createElement('span');
  npBpm.className = 'dj-np-bpm';
  npMeta.appendChild(npNote);
  npMeta.appendChild(npTitle);
  npMeta.appendChild(npBpm);

  const npControls = document.createElement('div');
  npControls.className = 'dj-np-controls';
  const npPrev = document.createElement('button');
  npPrev.type = 'button';
  npPrev.className = 'dj-np-btn';
  npPrev.title = 'Vorheriger Demo-Track';
  npPrev.setAttribute('aria-label', 'Vorheriger Demo-Track');
  npPrev.textContent = '⏮';
  const npPlay = document.createElement('button');
  npPlay.type = 'button';
  npPlay.className = 'dj-np-btn';
  npPlay.title = 'Play / Pause';
  npPlay.setAttribute('aria-label', 'Demo-Preview Play oder Pause');
  npPlay.textContent = '❚❚';
  const npNext = document.createElement('button');
  npNext.type = 'button';
  npNext.className = 'dj-np-btn';
  npNext.title = 'Nächster Demo-Track';
  npNext.setAttribute('aria-label', 'Nächster Demo-Track');
  npNext.textContent = '⏭';
  npControls.appendChild(npPrev);
  npControls.appendChild(npPlay);
  npControls.appendChild(npNext);
  nowPlayingEl.appendChild(npMeta);
  nowPlayingEl.appendChild(npControls);

  // Messages
  const messagesEl = document.createElement('div');
  messagesEl.className = 'dj-messages';
  messagesEl.setAttribute('aria-live', 'polite');

  // Footer
  const footer = document.createElement('div');
  footer.className = 'dj-footer';

  const suggestionsEl = document.createElement('div');
  suggestionsEl.className = 'dj-suggestions';
  suggestionsEl.hidden = true;
  suggestionsEl.setAttribute('role', 'listbox');
  suggestionsEl.setAttribute('aria-label', 'Passende Themen');

  const form = document.createElement('form');
  form.className = 'dj-form';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'dj-input';
  input.placeholder = 'Frage zu MiaMusica stellen …';
  input.setAttribute('aria-label', 'Frage an DJ Allegra');
  input.autocomplete = 'off';
  input.maxLength = 240;

  const sendBtn = document.createElement('button');
  sendBtn.type = 'submit';
  sendBtn.className = 'dj-send';
  sendBtn.setAttribute('aria-label', 'Absenden');
  sendBtn.textContent = '↑';

  form.appendChild(input);
  form.appendChild(sendBtn);

  const privacyEl = document.createElement('div');
  privacyEl.className = 'dj-privacy';
  privacyEl.textContent = '100 % lokal im Browser · keine Cloud-KI · nichts wird gespeichert';

  footer.appendChild(suggestionsEl);
  footer.appendChild(form);
  footer.appendChild(privacyEl);

  panel.appendChild(header);
  panel.appendChild(nowPlayingEl);
  panel.appendChild(messagesEl);
  panel.appendChild(footer);

  // Toggle button
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'dj-toggle';
  toggleBtn.setAttribute('aria-expanded', 'false');
  toggleBtn.setAttribute('aria-label', 'DJ Allegra öffnen — Jukebox-Guide & Schnellhilfe');

  const toggleVinyl = document.createElement('dj-allegra');
  toggleVinyl.setAttribute('size', '30');
  toggleVinyl.setAttribute('aria-hidden', 'true');
  const toggleLabel = document.createElement('span');
  toggleLabel.className = 'dj-toggle-label';
  const toggleMain = document.createElement('span');
  toggleMain.textContent = 'Frag DJ Allegra';
  const toggleSub = document.createElement('span');
  toggleSub.className = 'dj-toggle-sub';
  toggleSub.textContent = 'Guide & Schnellhilfe';
  toggleLabel.appendChild(toggleMain);
  toggleLabel.appendChild(toggleSub);
  toggleBtn.appendChild(toggleVinyl);
  toggleBtn.appendChild(toggleLabel);

  root.appendChild(panel);
  root.appendChild(toggleBtn);
  document.body.appendChild(root);

  // Wire Now-Playing controls
  npPrev.addEventListener('click', () => executeAction({ type: 'prevTrack' }));
  npPlay.addEventListener('click', () => executeAction({ type: 'togglePlay' }));
  npNext.addEventListener('click', () => executeAction({ type: 'nextTrack' }));

  // Sync skin, BPM, Now-Playing & play/pause state with #studioCard
  let chatActivity = null; // 'thinking' | 'speaking' | null
  let speakTimer = null;

  function applyAvatarState() {
    const card = document.getElementById('studioCard');
    const tags = document.getElementById('demoTags');
    const demoTitleEl = document.getElementById('demoTitle');
    const isPlaying = card ? !card.classList.contains('paused') : false;
    const bpmMatch = tags && tags.textContent ? tags.textContent.match(/(\d+)\s*BPM/i) : null;
    const bpm = bpmMatch ? bpmMatch[1] : '118';
    const state = chatActivity || (isPlaying ? 'playing' : 'idle');

    toggleVinyl.setAttribute('bpm', bpm);
    toggleVinyl.setAttribute('state', state);
    headerVinyl.setAttribute('bpm', bpm);
    headerVinyl.setAttribute('state', isOpen ? state : 'idle');

    if (card && demoTitleEl) {
      nowPlayingEl.hidden = false;
      npTitle.textContent = demoTitleEl.textContent || 'Live Preview';
      npBpm.textContent = bpm + ' BPM';
      npPlay.textContent = isPlaying ? '❚❚' : '▶';
    }
  }

  function pulseSpeaking(ms) {
    chatActivity = 'speaking';
    applyAvatarState();
    clearTimeout(speakTimer);
    speakTimer = setTimeout(() => {
      chatActivity = null;
      applyAvatarState();
    }, ms || 1100);
  }

  function syncSkin() {
    const card = document.getElementById('studioCard');
    if (!card) return;
    const skin = card.getAttribute('data-skin') || 'hifi';
    root.setAttribute('data-skin', skin);
  }

  syncSkin();
  applyAvatarState();
  const studioCard = document.getElementById('studioCard');
  if (studioCard && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => {
      syncSkin();
      applyAvatarState();
    }).observe(studioCard, { attributes: true, attributeFilter: ['data-skin', 'class'] });
  }
  const demoTags = document.getElementById('demoTags');
  if (demoTags && typeof MutationObserver !== 'undefined') {
    new MutationObserver(applyAvatarState).observe(demoTags, { childList: true, characterData: true, subtree: true });
  }
  const demoTitle = document.getElementById('demoTitle');
  if (demoTitle && typeof MutationObserver !== 'undefined') {
    new MutationObserver(applyAvatarState).observe(demoTitle, { childList: true, characterData: true, subtree: true });
  }

  // Subtle contextual toggle subtitle while scrolling (no popup, calm)
  const sectionHints = {
    highlights: 'Funktionen entdecken',
    vergleich: 'Fragen zum Vergleich?',
    starten: 'Setup-Berater starten',
    unterstuetzen: '70/30 Studiozeit-Topf',
    faq: 'Direkt nachfragen'
  };
  if (typeof IntersectionObserver !== 'undefined') {
    const visibleSections = new Map();
    const secObserver = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) visibleSections.set(e.target.id, e.intersectionRatio);
        else visibleSections.delete(e.target.id);
      });
      if (isOpen) return;
      let bestId = null;
      let bestRatio = 0;
      visibleSections.forEach((ratio, id) => {
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestId = id;
        }
      });
      toggleSub.textContent = (bestId && sectionHints[bestId]) || 'Guide & Schnellhilfe';
    }, { threshold: [0.25, 0.5] });

    Object.keys(sectionHints).forEach((id) => {
      const el = document.getElementById(id);
      if (el) secObserver.observe(el);
    });
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function clearSuggestions() {
    suggestionsEl.textContent = '';
    suggestionsEl.hidden = true;
  }

  function renderSuggestions(query) {
    if (!kb) {
      clearSuggestions();
      return;
    }
    const items = getSuggestions(query, 3, 0.9);
    suggestionsEl.textContent = '';
    if (items.length === 0) {
      suggestionsEl.hidden = true;
      return;
    }
    for (const intent of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dj-sugg-btn';
      b.setAttribute('role', 'option');
      b.textContent = intent.title;
      b.addEventListener('click', () => {
        input.value = '';
        clearSuggestions();
        lastUserQuery = intent.title;
        addUserMessage(intent.title);
        respondToIntent(intent.id);
      });
      suggestionsEl.appendChild(b);
    }
    suggestionsEl.hidden = false;
  }

  function showTyping() {
    hideTyping();
    const wrap = document.createElement('div');
    wrap.className = 'dj-msg is-bot';
    const bubble = document.createElement('div');
    bubble.className = 'dj-bubble dj-typing-bubble';
    bubble.setAttribute('aria-label', 'DJ Allegra sucht die passende Antwort');
    for (let i = 0; i < 3; i++) {
      const d = document.createElement('span');
      d.className = 'dj-typing-dot';
      bubble.appendChild(d);
    }
    wrap.appendChild(bubble);
    messagesEl.appendChild(wrap);
    typingEl = wrap;
    scrollToBottom();
  }

  function hideTyping() {
    if (typingEl && typingEl.parentNode) {
      typingEl.parentNode.removeChild(typingEl);
    }
    typingEl = null;
  }

  function addUserMessage(text) {
    const wrap = document.createElement('div');
    wrap.className = 'dj-msg is-user';
    const bubble = document.createElement('div');
    bubble.className = 'dj-bubble';
    bubble.textContent = text;
    wrap.appendChild(bubble);
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  function executeAction(action, btnEl) {
    if (!action) return;
    switch (action.type) {
      case 'setSkin': {
        const targetBtn = document.querySelector('[data-set-skin="' + action.skin + '"]');
        if (targetBtn) targetBtn.click();
        const card = document.getElementById('studioCard');
        if (card) {
          const rect = card.getBoundingClientRect();
          if (rect.top < 0 || rect.bottom > window.innerHeight) {
            card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
        track('dj_action', { type: 'setSkin', skin: action.skin });
        break;
      }
      case 'prevTrack': {
        const prevBtn = document.getElementById('prevBtn');
        if (prevBtn) prevBtn.click();
        track('dj_action', { type: 'prevTrack' });
        break;
      }
      case 'nextTrack': {
        const nextBtn = document.getElementById('nextBtn');
        if (nextBtn) nextBtn.click();
        track('dj_action', { type: 'nextTrack' });
        break;
      }
      case 'togglePlay': {
        const playBtn = document.getElementById('playBtn');
        if (playBtn) playBtn.click();
        track('dj_action', { type: 'togglePlay' });
        break;
      }
      case 'scrollTo': {
        const el = document.querySelector(action.target);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (window.innerWidth <= 480) setOpen(false);
        break;
      }
      case 'copyDocker': {
        const cmdEl = document.getElementById('dockerCmd');
        const cmd = cmdEl
          ? cmdEl.textContent
          : 'git clone https://github.com/gerardcarigiet/miamusica.git\ncd miamusica && cp .env.example .env\ndocker compose up -d --build';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cmd).then(() => {
            if (btnEl) {
              const orig = btnEl.textContent;
              btnEl.textContent = '✅ Kopiert!';
              setTimeout(() => { btnEl.textContent = orig; }, 2000);
            }
          }).catch(() => {});
        }
        track('dj_action', { type: 'copyDocker' });
        break;
      }
      case 'startWizard':
        startWizard();
        break;
      case 'openIntent':
        respondToIntent(action.intent);
        break;
      default:
        break;
    }
  }

  function appendFeedbackRow(wrap, intentId, intentTitle) {
    const row = document.createElement('div');
    row.className = 'dj-feedback';
    const label = document.createElement('span');
    label.textContent = 'Hilfreich?';
    const up = document.createElement('button');
    up.type = 'button';
    up.className = 'dj-fb-btn';
    up.setAttribute('aria-label', 'Ja, hilfreich');
    up.textContent = '👍';
    const down = document.createElement('button');
    down.type = 'button';
    down.className = 'dj-fb-btn';
    down.setAttribute('aria-label', 'Nein, nicht hilfreich');
    down.textContent = '👎';

    up.addEventListener('click', () => {
      track('dj_feedback', { id: intentId, helpful: true });
      row.textContent = 'Danke — freut mich!';
      row.classList.add('is-done');
    });

    down.addEventListener('click', () => {
      track('dj_feedback', { id: intentId, helpful: false });
      row.textContent = 'Danke für den Hinweis.';
      row.classList.add('is-done');
      addBotMessage('Schade, dass die Antwort noch nicht gereicht hat — schreib uns gern direkt, ich fülle dir die Vorlage vor:', {
        actions: [
          { type: 'mailto', label: '✉️ E-Mail an Support', primary: true, topic: intentTitle },
          { type: 'link', label: '🐛 GitHub Issue', url: (kb && kb.escalation && kb.escalation.githubIssues) || 'https://github.com/gerardcarigiet/miamusica/issues/new' }
        ]
      });
    });

    row.appendChild(label);
    row.appendChild(up);
    row.appendChild(down);
    wrap.appendChild(row);
  }

  function addBotMessage(text, options) {
    const opts = options || {};
    const wrap = document.createElement('div');
    wrap.className = 'dj-msg is-bot';

    const bubble = document.createElement('div');
    bubble.className = 'dj-bubble';
    appendFormattedText(bubble, text);
    wrap.appendChild(bubble);

    if (Array.isArray(opts.actions) && opts.actions.length > 0) {
      const actionsRow = document.createElement('div');
      actionsRow.className = 'dj-actions';
      for (const act of opts.actions) {
        if (act.type === 'link') {
          const a = document.createElement('a');
          a.className = 'dj-action-btn' + (act.primary ? ' is-primary' : '');
          a.href = act.url;
          if (/^https?:\/\//.test(act.url)) {
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
          }
          a.textContent = act.label;
          a.addEventListener('click', () => track('dj_action', { type: 'link', label: act.label }));
          actionsRow.appendChild(a);
        } else if (act.type === 'mailto') {
          const a = document.createElement('a');
          a.className = 'dj-action-btn' + (act.primary ? ' is-primary' : '');
          a.href = buildMailtoUrl(act.topic);
          a.textContent = act.label;
          a.addEventListener('click', () => track('dj_escalate', { channel: 'email' }));
          actionsRow.appendChild(a);
        } else {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'dj-action-btn' + (act.primary ? ' is-primary' : '');
          b.textContent = act.label;
          b.addEventListener('click', () => executeAction(act, b));
          actionsRow.appendChild(b);
        }
      }
      wrap.appendChild(actionsRow);
    }

    if (Array.isArray(opts.chips) && opts.chips.length > 0) {
      const chipsRow = document.createElement('div');
      chipsRow.className = 'dj-chips';
      for (const chip of opts.chips) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'dj-chip';
        b.textContent = chip.label;
        b.addEventListener('click', () => handleChip(chip));
        chipsRow.appendChild(b);
      }
      wrap.appendChild(chipsRow);
    }

    if (opts.feedbackId) {
      appendFeedbackRow(wrap, opts.feedbackId, opts.feedbackTitle);
    }

    messagesEl.appendChild(wrap);
    scrollToBottom();
    if (isOpen && !opts.silent) pulseSpeaking(1100);
  }

  function startWizard() {
    if (!kb || !kb.wizard) return;
    track('dj_topic', { id: 'wizard_start' });
    showWizardStep('step1');
  }

  function showWizardStep(stepKey) {
    const step = kb.wizard[stepKey];
    if (!step) return;
    const chips = step.options.map((opt) => ({
      label: opt.label,
      wizardNext: opt.next,
      wizardResult: opt.result
    }));
    addBotMessage(step.text, { chips });
  }

  function showWizardResult(resultKey) {
    const res = kb.wizard.results && kb.wizard.results[resultKey];
    if (!res) return;
    track('dj_wizard_result', { path: resultKey });
    addBotMessage(res.text, {
      actions: res.actions,
      chips: res.followUps,
      feedbackId: 'wizard_' + resultKey,
      feedbackTitle: 'Setup-Berater'
    });
  }

  function respondToIntent(intentId) {
    if (!kb) return;
    const intent = kb.intents.find((i) => i.id === intentId);
    if (!intent) return;
    lastTopicLabel = intent.title || intent.id;
    track('dj_topic', { id: intent.id });
    if (intent.action === 'startWizard') {
      startWizard();
      return;
    }
    if (intent.autoAction) {
      executeAction(intent.autoAction);
    }
    addBotMessage(intent.text, {
      actions: intent.actions,
      chips: intent.followUps,
      feedbackId: intent.noFeedback ? null : intent.id,
      feedbackTitle: intent.title
    });
  }

  function handleChip(chip) {
    clearSuggestions();
    addUserMessage(chip.label);
    if (chip.action === 'startWizard') {
      startWizard();
    } else if (chip.wizardNext) {
      showWizardStep(chip.wizardNext);
    } else if (chip.wizardResult) {
      showWizardResult(chip.wizardResult);
    } else if (chip.intent) {
      respondToIntent(chip.intent);
    }
  }

  function handleQuery(rawText) {
    const text = rawText.trim();
    if (!text) return;
    clearSuggestions();
    lastUserQuery = text;
    addUserMessage(text);

    root.classList.add('is-typing');
    chatActivity = 'thinking';
    applyAvatarState();
    showTyping();

    setTimeout(() => {
      hideTyping();
      root.classList.remove('is-typing');
      chatActivity = null;
      if (!kb) {
        addBotMessage('Ich konnte meine Wissensbasis gerade nicht laden. Schreib uns gern direkt an `allegra@miamusica.io`!', {
          actions: [{ type: 'mailto', label: '✉️ E-Mail schreiben', primary: true }]
        });
        return;
      }
      const match = matchIntent(text);
      if (match) {
        respondToIntent(match.id);
      } else {
        track('dj_unmatched');
        const nearMisses = getSuggestions(text, 2, 0.7);
        if (nearMisses.length > 0) {
          const chips = nearMisses.map((i) => ({ label: i.title, intent: i.id }));
          addBotMessage(kb.fallback.nearMissText || kb.fallback.text, {
            chips,
            actions: kb.fallback.actions
          });
        } else {
          addBotMessage(kb.fallback.text, {
            actions: kb.fallback.actions,
            chips: kb.fallback.followUps
          });
        }
      }
    }, 240);
  }

  function renderGreeting() {
    messagesEl.textContent = '';
    clearSuggestions();
    lastUserQuery = '';
    lastTopicLabel = '';
    if (!kb) return;
    titleEl.textContent = kb.name || 'DJ Allegra';
    subtitleText.textContent = kb.subtitle || 'Jukebox-Guide & Schnellhilfe';
    if (kb.footerNote) privacyEl.textContent = kb.footerNote;
    const greetingText = kb.greetingBody
      ? getTimeGreeting() + ' ' + kb.greetingBody
      : (kb.greeting || 'Allegra!');
    addBotMessage(greetingText, { chips: kb.starterChips, silent: true });
  }

  function loadKb() {
    if (kb) return Promise.resolve(kb);
    if (kbLoading) return kbLoading;
    kbLoading = fetch(KB_URL, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then((data) => {
        kb = data;
        return kb;
      })
      .catch(() => {
        kbLoading = null;
        return null;
      });
    return kbLoading;
  }

  function setOpen(next, intentId) {
    isOpen = Boolean(next);
    root.classList.toggle('is-open', isOpen);
    panel.setAttribute('aria-hidden', String(!isOpen));
    toggleBtn.setAttribute('aria-expanded', String(isOpen));
    if (!isOpen) clearSuggestions();
    applyAvatarState();

    if (isOpen) {
      const ready = !initialized
        ? (() => {
            initialized = true;
            track('dj_open');
            return loadKb().then((data) => {
              if (data) {
                renderGreeting();
              } else {
                addBotMessage('Hoppla — die lokale Wissensdatei konnte nicht geladen werden. Schreib uns gern direkt an `allegra@miamusica.io`.', {
                  actions: [{ type: 'mailto', label: '✉️ E-Mail schreiben', primary: true }]
                });
              }
              return data;
            });
          })()
        : loadKb();

      if (intentId) {
        ready.then((data) => {
          if (!data) return;
          if (intentId === 'startWizard') startWizard();
          else respondToIntent(intentId);
        });
      }
      setTimeout(() => input.focus(), 140);
    } else {
      toggleBtn.focus();
    }
  }

  toggleBtn.addEventListener('click', () => setOpen(!isOpen));
  closeBtn.addEventListener('click', () => setOpen(false));
  resetBtn.addEventListener('click', () => {
    if (kb) renderGreeting();
    input.focus();
  });

  input.addEventListener('input', () => {
    renderSuggestions(input.value);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = input.value;
    if (!val.trim()) return;
    input.value = '';
    handleQuery(val);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      setOpen(false);
    }
  });

  // Declarative triggers on the page: <button data-open-dj="carplay_setup">
  document.addEventListener('click', (e) => {
    const trigger = e.target && e.target.closest ? e.target.closest('[data-open-dj]') : null;
    if (!trigger) return;
    const topic = trigger.getAttribute('data-open-dj') || '';
    setOpen(true, topic || null);
  });

  // Minimal global API for reuse across pages/widgets
  window.djAllegra = {
    open: (intentId) => setOpen(true, intentId || null),
    close: () => setOpen(false),
    toggle: () => setOpen(!isOpen),
    ask: (text) => {
      setOpen(true);
      loadKb().then(() => handleQuery(String(text || '')));
    }
  };
})();
