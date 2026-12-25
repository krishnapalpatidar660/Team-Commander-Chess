const isNativeCapacitor = window.location.protocol === 'capacitor:' ||
  (window.location.hostname === 'localhost' && window.location.port === '');

const savedServerUrl = localStorage.getItem('tcc_server_url') ||
  (isNativeCapacitor ? 'http://10.0.2.2:3000' : window.location.origin);

const serverUrlInput = document.getElementById('server-url');
serverUrlInput.value = savedServerUrl;

let socket = null;

function triggerHaptic(style = 'LIGHT') {
  try {
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics) {
      window.Capacitor.Plugins.Haptics.impact({ style });
    }
  } catch (e) {}
}

function connectToGameServer(url) {
  if (socket) socket.disconnect();
  const cleanUrl = url.trim().replace(/\/$/, '');
  localStorage.setItem('tcc_server_url', cleanUrl);

  const connDot = document.getElementById('conn-dot');
  connDot.className = 'conn-status offline';
  connDot.textContent = '● Connecting...';

  socket = io(cleanUrl, { transports: ['websocket', 'polling'], reconnectionAttempts: 10 });
  socket.on('connect', () => {
    connDot.className = 'conn-status online';
    connDot.textContent = '● Server Connected';
    document.getElementById('lobby-error').classList.add('hidden');
  });
  socket.on('connect_error', () => {
    connDot.className = 'conn-status offline';
    connDot.textContent = '● Server Unreachable';
  });
  bindSocketEvents();
}

document.getElementById('btn-save-server').addEventListener('click', () => connectToGameServer(serverUrlInput.value));

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.dataset.tab;
    document.getElementById('panel-board').classList.toggle('active-tab', target === 'board');
    document.getElementById('panel-suggestions').classList.toggle('active-tab', target === 'suggestions');
    document.getElementById('panel-squad').classList.toggle('active-tab', target === 'squad');
  });
});

let myRoomId = null, mySide = null, myName = '', gameState = null, selectedSquare = null, legalTargets = [];
let localChess = new Chess();
let soundEnabled = true;
let localStream = null, isMicJoined = false, isMicMuted = false;
const peers = {};
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

let audioCtx = null;
function playWoodSound(type = 'move') {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const oscGain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(type === 'capture' ? 215 : 150, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.085);
    oscGain.gain.setValueAtTime(type === 'capture' ? 0.58 : 0.42, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(oscGain);
    oscGain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
    const bufferSize = audioCtx.sampleRate * 0.045;
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.24));
    const noise = audioCtx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(type === 'capture' ? 1180 : 760, now);
    filter.Q.setValueAtTime(2.6, now);
    const noiseGain = audioCtx.createGain();
    noiseGain.gain.setValueAtTime(type === 'capture' ? 0.68 : 0.4, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(audioCtx.destination);
    noise.start(now);
  } catch (e) {}
}

document.getElementById('btn-sound-toggle').addEventListener('click', (e) => {
  soundEnabled = !soundEnabled;
  e.target.textContent = soundEnabled ? '🔊' : '🔇';
  if (soundEnabled) playWoodSound('move');
});

function getStauntonPieceSVG(color, type) {
  const isWhite = color === 'w';
  const bodyGrad = isWhite ? 'url(#realBoxwood)' : 'url(#realEbony)';
  const collarGrad = isWhite ? 'url(#boxwoodCollar)' : 'url(#ebonyCollar)';
  const strokeCol = isWhite ? '#4a2e12' : '#080402';
  const rimHighlight = isWhite ? 'rgba(255, 252, 240, 0.85)' : 'rgba(165, 130, 102, 0.45)';
  const innerShadow = isWhite ? 'rgba(120, 75, 28, 0.45)' : 'rgba(0, 0, 0, 0.75)';
  const defs = `<defs><linearGradient id="realBoxwood" x1="15%" y1="10%" x2="88%" y2="90%"><stop offset="0%" stop-color="#fff9eb"/><stop offset="28%" stop-color="#ebd09e"/><stop offset="68%" stop-color="#c99b56"/><stop offset="100%" stop-color="#8f6127"/></linearGradient><linearGradient id="boxwoodCollar" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#f7e3bc"/><stop offset="50%" stop-color="#c4934b"/><stop offset="100%" stop-color="#7d521e"/></linearGradient><linearGradient id="realEbony" x1="15%" y1="10%" x2="88%" y2="90%"><stop offset="0%" stop-color="#694d3b"/><stop offset="26%" stop-color="#362419"/><stop offset="65%" stop-color="#1c110b"/><stop offset="100%" stop-color="#090503"/></linearGradient><linearGradient id="ebonyCollar" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#593f2f"/><stop offset="50%" stop-color="#261810"/><stop offset="100%" stop-color="#0a0503"/></linearGradient></defs>`;
  const pedestalBase = `<ellipse cx="22.5" cy="40.3" rx="13.5" ry="2.1" fill="#164223" stroke="#0b2412" stroke-width="0.7"/><path d="M9.5 39.5 C9.5 37.2, 12 36.2, 22.5 36.2 C33 36.2, 35.5 37.2, 35.5 39.5 Z" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.3"/><ellipse cx="22.5" cy="36.2" rx="11.2" ry="1.8" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.1"/>`;
  const shapes = {
    P: `${pedestalBase}<path d="M14.5 36 C15.2 29.5, 18.2 25.5, 19.3 21.5 H25.7 C26.8 25.5, 29.8 29.5, 30.5 36 Z" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35"/><ellipse cx="22.5" cy="21.2" rx="6.4" ry="1.8" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.2"/><circle cx="22.5" cy="14.5" r="5.6" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35"/><path d="M19.5 12 A3.5 3.5 0 0 1 22.8 10.6" fill="none" stroke="${rimHighlight}" stroke-width="1.3" stroke-linecap="round"/>`,
    R: `${pedestalBase}<path d="M13.5 36 L15.6 18.5 H29.4 L31.5 36 Z" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35"/><ellipse cx="22.5" cy="18.6" rx="7.6" ry="1.7" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.2"/><path d="M13.2 18.2 L12.2 10.8 H16.2 V13.8 H19.6 V10.8 H25.4 V13.8 H28.8 V10.8 H32.8 L31.8 18.2 Z" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35" stroke-linejoin="round"/>`,
    N: `${pedestalBase}<path d="M13.5 36 C13.5 29, 16.5 24.5, 18.8 21.5 C15.8 20.6, 12.6 21.4, 11.4 18.4 C10.4 15.6, 14.2 11.2, 17.5 9.2 L16.4 5.8 L21.6 7.8 C27.2 7.8, 32.6 13.2, 32.6 22.5 C32.6 28.5, 30.4 32.5, 31.5 36 Z" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35" stroke-linejoin="round"/><circle cx="17.2" cy="13.5" r="1.15" fill="${strokeCol}"/><path d="M18.8 21.5 C21.2 21.2, 23 19.6, 23.5 17.8" fill="none" stroke="${innerShadow}" stroke-width="1.2" stroke-linecap="round"/><path d="M23.5 10.2 C27.5 12.4, 29.6 17.8, 29.4 25.5" fill="none" stroke="${rimHighlight}" stroke-width="1.3" stroke-linecap="round"/>`,
    B: `${pedestalBase}<path d="M14 36 C15 30, 17.8 26.5, 18.8 23.2 H26.2 C27.2 26.5, 30 30, 31 36 Z" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35"/><ellipse cx="22.5" cy="23" rx="6.8" ry="1.7" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.2"/><path d="M16.6 22.8 C14.6 16.8, 17.6 10.6, 22.5 8.2 C27.4 10.6, 30.4 16.8, 28.4 22.8 Z" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35"/><path d="M24.2 11.2 L26.8 15.8" stroke="${strokeCol}" stroke-width="1.5" stroke-linecap="round"/><circle cx="22.5" cy="6.2" r="2.1" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.25"/>`,
    Q: `${pedestalBase}<path d="M13 36 L9.8 15.2 L15.8 22.2 L22.5 11.8 L29.2 22.2 L35.2 15.2 L32 36 Z" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35" stroke-linejoin="round"/><ellipse cx="22.5" cy="31.5" rx="9.2" ry="1.6" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.1"/><circle cx="9.8" cy="13.6" r="1.7" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.15"/><circle cx="22.5" cy="9.8" r="2.0" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.15"/><circle cx="35.2" cy="13.6" r="1.7" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.15"/>`,
    K: `${pedestalBase}<path d="M13 36 L12 19.5 C12 15.5, 17 14.2, 22.5 14.2 C28 14.2, 33 15.5, 33 19.5 L32 36 Z" fill="${bodyGrad}" stroke="${strokeCol}" stroke-width="1.35"/><ellipse cx="22.5" cy="31.5" rx="9.2" ry="1.6" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.1"/><ellipse cx="22.5" cy="19.2" rx="9.8" ry="1.6" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.1"/><path d="M21.1 4.5 H23.9 V7.6 H27 V10.2 H23.9 V14.2 H21.1 V10.2 H18 V7.6 H21.1 Z" fill="${collarGrad}" stroke="${strokeCol}" stroke-width="1.25" stroke-linejoin="round"/>`
  };
  return `<svg class="staunton-piece" viewBox="0 0 45 44" xmlns="http://www.w3.org/2000/svg">${defs}${shapes[type]}</svg>`;
}

const lobbyScreen = document.getElementById('lobby-screen');
const gameScreen = document.getElementById('game-screen');
const lobbyError = document.getElementById('lobby-error');
function showError(msg) { lobbyError.textContent = msg; lobbyError.classList.remove('hidden'); }

document.getElementById('btn-create-room').addEventListener('click', () => {
  if (!socket || !socket.connected) return showError('Not connected to Game Server. Check the Server URL above.');
  const playerName = document.getElementById('player-name').value.trim();
  const teamName = document.getElementById('create-team-name').value.trim() || 'Royal Knights';
  const botDifficulty = document.getElementById('bot-difficulty').value;
  if (!playerName) return showError('Please enter your Player Callsign first.');
  socket.emit('create_room', { playerName, teamName, botDifficulty }, (res) => {
    if (res.error) return showError(res.error);
    myName = playerName; myRoomId = res.roomId; mySide = res.side; enterArena(res.state);
  });
});

document.getElementById('btn-join-room').addEventListener('click', () => {
  if (!socket || !socket.connected) return showError('Not connected to Game Server. Check the Server URL above.');
  const playerName = document.getElementById('player-name').value.trim();
  const roomId = document.getElementById('join-room-id').value.trim().toUpperCase();
  const teamName = document.getElementById('join-team-name').value.trim();
  const preferredSide = document.querySelector('input[name="side-choice"]:checked').value;
  if (!playerName) return showError('Please enter your Player Callsign first.');
  if (!roomId || roomId.length < 4) return showError('Enter a valid 6-digit Game ID.');
  socket.emit('join_room', { roomId, playerName, teamName, preferredSide }, (res) => {
    if (res.error) return showError(res.error);
    myName = playerName; myRoomId = res.roomId; mySide = res.side; enterArena(res.state);
  });
});

function enterArena(state) {
  lobbyScreen.classList.remove('active');
  gameScreen.classList.add('active');
  document.getElementById('display-room-id').textContent = myRoomId;
  renderCoordinates();
  updateGameState(state);
}

function renderCoordinates() {
  const files = mySide === 'b' ? ['H','G','F','E','D','C','B','A'] : ['A','B','C','D','E','F','G','H'];
  const ranks = mySide === 'b' ? ['1','2','3','4','5','6','7','8'] : ['8','7','6','5','4','3','2','1'];
  ['files-top', 'files-bottom'].forEach((id) => { document.getElementById(id).innerHTML = files.map((f) => `<span>${f}</span>`).join(''); });
  ['ranks-left', 'ranks-right'].forEach((id) => { document.getElementById(id).innerHTML = ranks.map((r) => `<span>${r}</span>`).join(''); });
}

document.getElementById('copy-room-btn').addEventListener('click', () => { if (myRoomId) { navigator.clipboard.writeText(myRoomId); alert(`Table ID ${myRoomId} copied!`); } });
document.getElementById('live-bot-difficulty').addEventListener('change', (e) => socket.emit('set_bot_difficulty', { difficulty: e.target.value }));

function bindSocketEvents() {
  socket.on('room_updated', (state) => updateGameState(state));
  socket.on('team_suggestions_updated', ({ suggestions }) => { if (gameState) { gameState.suggestions = suggestions; renderSuggestions(); renderGhostArrows(); } });
  socket.on('move_executed', ({ move, state, ratingSummary }) => {
    selectedSquare = null; legalTargets = [];
    playWoodSound(move && move.captured ? 'capture' : 'move');
    triggerHaptic(move && move.captured ? 'HEAVY' : 'MEDIUM');
    updateGameState(state);
    if (state.isGameOver) showGameOverModal(state, ratingSummary);
  });
  socket.on('team_chat_message', (msg) => {
    const box = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = 'chat-msg';
    div.innerHTML = `${msg.isCaptain ? '<span class="cap-tag">[CAPTAIN]</span> ' : ''}<strong>${escapeHtml(msg.sender)}:</strong> ${escapeHtml(msg.text)}`;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  });
  socket.on('voice_peer_joined', async ({ peerId }) => { if (isMicJoined) await createPeerConnection(peerId, true); });
  socket.on('webrtc_signal', async ({ senderId, signal }) => {
    const pc = await createPeerConnection(senderId, false);
    if (signal.sdp) {
      await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      if (signal.sdp.type === 'offer') {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc_signal', { targetId: senderId, signal: { sdp: pc.localDescription } });
      }
    } else if (signal.candidate) {
      try { await pc.addIceCandidate(new RTCIceCandidate(signal.candidate)); } catch (e) {}
    }
  });
  socket.on('voice_peer_left', ({ peerId }) => {
    if (peers[peerId]) { peers[peerId].close(); delete peers[peerId]; }
    const audioEl = document.getElementById(`audio-${peerId}`);
    if (audioEl) audioEl.remove();
    updatePeerCount();
  });
}

function escapeHtml(str) { return str.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
function isMyCaptain() { return gameState && mySide && gameState.teams[mySide].captainId === socket.id; }

function updateGameState(state) {
  gameState = state;
  localChess.load(state.fen);
  const turnBanner = document.getElementById('turn-banner');
  const activeTeam = state.teams[state.turn];
  if (state.isGameOver) { turnBanner.textContent = `OVER: ${state.endReason.toUpperCase()}`; turnBanner.style.background = '#7f1d1d'; }
  else if (activeTeam.isBot) { turnBanner.textContent = `🤖 AI THINKING...`; turnBanner.style.background = '#3b2414'; }
  else { const isOurTurn = state.turn === mySide; turnBanner.textContent = isOurTurn ? `YOUR TURN` : `OPPONENT TURN`; turnBanner.style.background = isOurTurn ? '#1e4620' : '#2b1b11'; }

  const botBar = document.getElementById('bot-control-bar');
  if (state.teams.b.isBot) { botBar.classList.remove('hidden'); document.getElementById('live-bot-difficulty').value = state.botDifficulty; }
  else botBar.classList.add('hidden');

  const roleBanner = document.getElementById('role-banner');
  const captain = isMyCaptain();
  const sideLabel = mySide === 'w' ? 'WHITE' : 'BLACK';
  if (captain) { roleBanner.innerHTML = `<strong>${sideLabel} CAPTAIN 👑</strong> — Play the official move or accept a suggestion.`; document.getElementById('move-instruction').textContent = 'Tap piece & square to play OFFICIAL move.'; }
  else { roleBanner.innerHTML = `<strong>${sideLabel} ADVISOR 🎯</strong> — Suggest moves & discuss via voice.`; document.getElementById('move-instruction').textContent = 'Tap piece & square to place ghost arrow for Captain.'; }

  const rematchBtn = document.getElementById('btn-rematch');
  if (state.isGameOver && captain) rematchBtn.classList.remove('hidden');
  else rematchBtn.classList.add('hidden');

  renderTeams(); renderCapturedPieces(); renderBoard(); renderSuggestions(); renderGhostArrows();
}

function renderCapturedPieces() {
  const startCounts = { P: 8, R: 2, N: 2, B: 2, Q: 1 };
  const current = { w: { P: 0, R: 0, N: 0, B: 0, Q: 0 }, b: { P: 0, R: 0, N: 0, B: 0, Q: 0 } };
  localChess.board().forEach((row) => row.forEach((sq) => { if (sq && sq.type !== 'k') current[sq.color][sq.type.toUpperCase()] += 1; }));
  const symbolsW = { P: '♙', R: '♖', N: '♘', B: '♗', Q: '♕' };
  const symbolsB = { P: '♟', R: '♜', N: '♞', B: '♝', Q: '♛' };
  let byW = '', byB = '';
  ['Q', 'R', 'B', 'N', 'P'].forEach((t) => { byW += symbolsB[t].repeat(Math.max(0, startCounts[t] - current.b[t])); byB += symbolsW[t].repeat(Math.max(0, startCounts[t] - current.w[t])); });
  document.getElementById('captured-by-w').innerHTML = byW ? `<span style="color:#d9a75a;font-size:11px;margin-right:5px;">Captured:</span><span style="color:#a8896c;">${byW}</span>` : `<span style="color:#6e523d;font-size:11px;">No captures yet</span>`;
  document.getElementById('captured-by-b').innerHTML = byB ? `<span style="color:#d9a75a;font-size:11px;margin-right:5px;">Captured:</span><span style="color:#edd3a4;">${byB}</span>` : `<span style="color:#6e523d;font-size:11px;">No captures yet</span>`;
}

function renderTeams() {
  ['w', 'b'].forEach((side) => {
    const team = gameState.teams[side];
    document.getElementById(`name-team-${side}`).textContent = team.name;
    document.getElementById(`rank-team-${side}`).textContent = team.isBot ? `AI ${team.rating}` : `ELO ${team.rating}`;
    const ul = document.getElementById(`members-${side}`);
    ul.innerHTML = '';
    team.members.forEach((m) => {
      const li = document.createElement('li');
      li.className = 'member-item';
      const capTag = m.isBot ? '<span class="captain-badge">AI</span>' : (m.isCaptain ? '<span class="captain-badge">CAP</span>' : '');
      const icon = m.isBot ? '🤖' : (m.muted ? '🔇' : '🎙️');
      const promoteBtn = (!m.isBot && side === mySide && isMyCaptain() && !m.isCaptain) ? `<button class="btn leather-btn small" style="padding:2px 6px;font-size:10px;margin-left:5px;" onclick="transferCaptain('${m.id}')">Crown</button>` : '';
      li.innerHTML = `<div><span>${icon} ${escapeHtml(m.name)}</span>${capTag}</div><div><span style="color:#c2ab94;font-size:12px;">${m.rating}</span>${promoteBtn}</div>`;
      ul.appendChild(li);
    });
  });
}

window.transferCaptain = (targetMemberId) => socket.emit('transfer_captain', { targetMemberId });

function renderBoard() {
  const boardEl = document.getElementById('chessboard');
  boardEl.innerHTML = '';
  const board = localChess.board();
  const lastMove = gameState.history.length > 0 ? gameState.history[gameState.history.length - 1] : null;
  const kingInCheck = localChess.in_check();
  const turnColor = localChess.turn();
  const ranks = mySide === 'b' ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const files = mySide === 'b' ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  ranks.forEach((r) => files.forEach((c) => {
    const sqName = String.fromCharCode(97 + c) + (8 - r);
    const sqDiv = document.createElement('div');
    sqDiv.className = `square ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
    const piece = board[r][c];
    if (piece) sqDiv.classList.add('has-piece');
    if (selectedSquare === sqName) sqDiv.classList.add('selected');
    if (legalTargets.includes(sqName)) sqDiv.classList.add('legal');
    if (lastMove && (lastMove.from === sqName || lastMove.to === sqName)) sqDiv.classList.add('last-move');
    if (kingInCheck && piece && piece.type === 'k' && piece.color === turnColor) sqDiv.classList.add('in-check');
    if (piece) sqDiv.innerHTML = getStauntonPieceSVG(piece.color, piece.type.toUpperCase());
    sqDiv.addEventListener('click', () => onSquareClick(sqName));
    boardEl.appendChild(sqDiv);
  }));
}

function onSquareClick(sqName) {
  if (!gameState || gameState.isGameOver || gameState.turn !== mySide) return;
  const piece = localChess.get(sqName);
  if (selectedSquare && legalTargets.includes(sqName)) {
    if (isMyCaptain()) socket.emit('captain_play_move', { from: selectedSquare, to: sqName, promotion: 'q' });
    else { socket.emit('suggest_move', { from: selectedSquare, to: sqName, promotion: 'q' }); playWoodSound('move'); triggerHaptic('LIGHT'); }
    selectedSquare = null; legalTargets = []; renderBoard(); return;
  }
  if (piece && piece.color === mySide) { selectedSquare = sqName; legalTargets = localChess.moves({ square: sqName, verbose: true }).map((m) => m.to); playWoodSound('move'); triggerHaptic('LIGHT'); }
  else { selectedSquare = null; legalTargets = []; }
  renderBoard();
}

function renderSuggestions() {
  const listEl = document.getElementById('suggestions-list');
  const suggestions = gameState.turn === mySide ? (gameState.suggestions || []) : [];
  document.getElementById('suggestion-count').textContent = suggestions.length;
  document.getElementById('tab-sug-badge').textContent = suggestions.length;
  listEl.innerHTML = '';
  if (suggestions.length === 0) { listEl.innerHTML = '<div class="empty-state">No move suggestions yet.</div>'; return; }
  const captain = isMyCaptain();
  suggestions.forEach((s) => {
    const item = document.createElement('div');
    item.className = 'suggestion-item';
    const actionBtn = captain ? `<button class="btn brass-btn small" onclick="acceptSuggestion('${s.from}', '${s.to}', '${s.promotion}')">Play ${s.san}</button>` : `<span style="color:#4ade80;font-size:11px;">Sent</span>`;
    item.innerHTML = `<div><span class="suggestion-move">${s.san}</span> <span style="color:#c2ab94;font-size:12px;">(${s.from}→${s.to}) by <strong>${escapeHtml(s.playerName)}</strong></span></div>${actionBtn}`;
    listEl.appendChild(item);
  });
}

window.acceptSuggestion = (from, to, promotion) => { socket.emit('captain_play_move', { from, to, promotion }); document.querySelector('.tab-btn[data-tab="board"]').click(); };

function squareToCoords(sqName) {
  const file = sqName.charCodeAt(0) - 97;
  const rank = 8 - parseInt(sqName[1], 10);
  return { x: (mySide === 'b' ? 7 - file : file) * 100 + 50, y: (mySide === 'b' ? 7 - rank : rank) * 100 + 50 };
}

function renderGhostArrows() {
  const svg = document.getElementById('arrow-overlay');
  svg.innerHTML = `<defs><marker id="arrowhead" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto"><polygon points="0 0, 6 3, 0 6" fill="#d9a75a" /></marker></defs>`;
  if (gameState.turn !== mySide) return;
  (gameState.suggestions || []).forEach((s) => {
    const start = squareToCoords(s.from), end = squareToCoords(s.to);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', start.x); line.setAttribute('y1', start.y); line.setAttribute('x2', end.x); line.setAttribute('y2', end.y);
    line.setAttribute('stroke', 'rgba(217, 167, 90, 0.88)'); line.setAttribute('stroke-width', '14'); line.setAttribute('stroke-linecap', 'round'); line.setAttribute('marker-end', 'url(#arrowhead)');
    svg.appendChild(line);
  });
}

document.getElementById('chat-form').addEventListener('submit', (e) => { e.preventDefault(); const input = document.getElementById('chat-input'); if (input.value.trim()) { socket.emit('team_chat', { text: input.value }); input.value = ''; } });
document.getElementById('btn-rematch').addEventListener('click', () => socket.emit('rematch'));

function showGameOverModal(state, ratingSummary) {
  const modal = document.getElementById('gameover-modal');
  document.getElementById('modal-title').textContent = state.endReason.toUpperCase();
  document.getElementById('modal-subtitle').textContent = state.winnerSide ? `${state.teams[state.winnerSide].name} Wins!` : 'Match ended in a Draw.';
  const box = document.getElementById('modal-rating-box');
  if (ratingSummary) {
    const lines = [];
    if (!ratingSummary.winIsBot) { lines.push(`<div><strong>${escapeHtml(ratingSummary.winTeamStats.displayName)}</strong>: +${ratingSummary.delta} Team ELO (Now ${ratingSummary.winTeamStats.rating})</div>`); lines.push(`<div style="color:#d9a75a;">Squad members upgraded (+25% Captain Bonus)!</div>`); }
    else lines.push(`<div><strong>Computer AI</strong> won the match!</div>`);
    if (!ratingSummary.loseIsBot) lines.push(`<div><strong>${escapeHtml(ratingSummary.loseTeamStats.displayName)}</strong>: -${ratingSummary.delta} Team ELO (Now ${ratingSummary.loseTeamStats.rating})</div>`);
    box.innerHTML = lines.join('');
  } else box.textContent = 'No ELO change on draw.';
  modal.classList.remove('hidden');
}

document.getElementById('btn-close-modal').addEventListener('click', () => document.getElementById('gameover-modal').classList.add('hidden'));

const micBtn = document.getElementById('btn-mic-toggle');
micBtn.addEventListener('click', async () => {
  if (!isMicJoined) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      isMicJoined = true; isMicMuted = false; updateMicButton();
      const teammates = gameState.teams[mySide].members.filter((m) => !m.isBot && m.id !== socket.id);
      for (const tm of teammates) await createPeerConnection(tm.id, true);
    } catch (err) { alert('Microphone permission denied. Allow microphone access in App Settings or use HTTPS.'); }
  } else {
    isMicMuted = !isMicMuted;
    localStream.getAudioTracks().forEach((track) => { track.enabled = !isMicMuted; });
    socket.emit('voice_mute_status', { muted: isMicMuted });
    updateMicButton();
  }
});

function updateMicButton() {
  if (!isMicJoined) { micBtn.className = 'btn small voice-btn off'; micBtn.textContent = '🎙️ Voice'; }
  else if (isMicMuted) { micBtn.className = 'btn small voice-btn muted'; micBtn.textContent = '🔇 Muted'; }
  else { micBtn.className = 'btn small voice-btn on'; micBtn.textContent = '🎙️ Live'; }
}

async function createPeerConnection(peerId, isInitiator) {
  if (peers[peerId]) return peers[peerId];
  const pc = new RTCPeerConnection(rtcConfig);
  peers[peerId] = pc;
  if (localStream) localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  pc.onicecandidate = (event) => { if (event.candidate) socket.emit('webrtc_signal', { targetId: peerId, signal: { candidate: event.candidate } }); };
  pc.ontrack = (event) => {
    let audioEl = document.getElementById(`audio-${peerId}`);
    if (!audioEl) { audioEl = document.createElement('audio'); audioEl.id = `audio-${peerId}`; audioEl.autoplay = true; document.getElementById('audio-container').appendChild(audioEl); }
    audioEl.srcObject = event.streams[0];
    updatePeerCount();
  };
  if (isInitiator) { const offer = await pc.createOffer(); await pc.setLocalDescription(offer); socket.emit('webrtc_signal', { targetId: peerId, signal: { sdp: pc.localDescription } }); }
  updatePeerCount();
  return pc;
}

function updatePeerCount() { document.getElementById('voice-peer-count').textContent = `${Object.keys(peers).length} connected`; }

connectToGameServer(savedServerUrl);
