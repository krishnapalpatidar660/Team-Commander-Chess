// ============================================================
// Server Connection & Capacitor Detection
// ============================================================
const DEFAULT_SERVER_URL = 'https://team-commander-chess.vercel.app';

const isNativeCapacitor =
  window.location.protocol === 'capacitor:' ||
  Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) ||
  (window.location.hostname === 'localhost' && window.location.port === '');

const rawSavedUrl = (localStorage.getItem('tcc_server_url') || '').trim().replace(/\/$/, '');
// Migrate old emulator default automatically when running as a native app
const savedServerUrl = (isNativeCapacitor && (!rawSavedUrl || rawSavedUrl === 'http://10.0.2.2:3000'))
  ? DEFAULT_SERVER_URL
  : (rawSavedUrl || (isNativeCapacitor ? DEFAULT_SERVER_URL : window.location.origin));

let currentServerUrl = savedServerUrl.trim().replace(/\/$/, '');

const serverBar = document.getElementById('server-bar');
const serverUrlInput = document.getElementById('server-url');
serverUrlInput.value = currentServerUrl;
// Server URL bar stays collapsed by default since the live server is permanent;
// users can still tap the 🌐 Server button to inspect or change it anytime.

let socket = null;

function triggerHaptic(style = 'LIGHT') {
  try {
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics) {
      window.Capacitor.Plugins.Haptics.impact({ style });
    }
  } catch (e) {}
}

let toastTimer = null;
function showToast(msg, duration = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

function connectToGameServer(url) {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
  }
  currentServerUrl = (url || window.location.origin).trim().replace(/\/$/, '');
  localStorage.setItem('tcc_server_url', currentServerUrl);
  serverUrlInput.value = currentServerUrl;

  const connDot = document.getElementById('conn-dot');
  connDot.className = 'conn-status offline';
  connDot.textContent = '● Connecting...';

  socket = io(currentServerUrl, {
    transports: ['polling', 'websocket'],
    reconnectionAttempts: 15,
    timeout: 15000,
    withCredentials: false
  });
  socket.on('connect', () => {
    connDot.className = 'conn-status online';
    connDot.textContent = '● Connected';
    document.getElementById('lobby-error').classList.add('hidden');
  });
  socket.on('connect_error', () => {
    connDot.className = 'conn-status offline';
    connDot.textContent = '● Unreachable';
  });
  socket.on('disconnect', () => {
    connDot.className = 'conn-status offline';
    connDot.textContent = '● Disconnected';
  });
  bindSocketEvents();
}

document.getElementById('btn-toggle-server-bar').addEventListener('click', () => {
  serverBar.classList.toggle('hidden');
});
document.getElementById('btn-save-server').addEventListener('click', () => {
  connectToGameServer(serverUrlInput.value);
  showToast('Reconnecting to server…');
});

// ============================================================
// Lobby Mode Selector, Saved Callsign & Deep Links
// ============================================================
let selectedTeamSize = 'open';
let selectedAiDiff = 'medium';

const playerNameInput = document.getElementById('player-name');
const createTeamInput = document.getElementById('create-team-name');
const aiTeamInput = document.getElementById('ai-team-name');
playerNameInput.value = localStorage.getItem('tcc_player_name') || '';
const savedTeamName = localStorage.getItem('tcc_team_name') || '';
createTeamInput.value = savedTeamName;
aiTeamInput.value = savedTeamName;

function saveIdentityInputs(name, team) {
  if (name) localStorage.setItem('tcc_player_name', name);
  if (team) localStorage.setItem('tcc_team_name', team);
}

function selectLobbyMode(mode) {
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.getElementById('mode-panel-team').classList.toggle('active', mode === 'team');
  document.getElementById('mode-panel-ai').classList.toggle('active', mode === 'ai');
}

document.querySelectorAll('.mode-tab').forEach((btn) => {
  btn.addEventListener('click', () => selectLobbyMode(btn.dataset.mode));
});

document.querySelectorAll('#team-size-pills .size-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('#team-size-pills .size-pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    selectedTeamSize = pill.dataset.size;
  });
});

document.querySelectorAll('#ai-difficulty-grid .diff-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('#ai-difficulty-grid .diff-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    selectedAiDiff = card.dataset.diff;
  });
});

// Pre-fill Table ID from shared invite link (?room=XXXXXX)
const urlParams = new URLSearchParams(window.location.search);
const invitedRoom = urlParams.get('room');
if (invitedRoom) {
  const cleanRoom = invitedRoom.trim().toUpperCase().slice(0, 6);
  document.getElementById('join-room-id').value = cleanRoom;
  selectLobbyMode('team');
  showToast(`Invite loaded for Table ${cleanRoom}! Enter your callsign to join.`);
}

// Mobile tabs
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

// ============================================================
// Audio Effects (Realistic Wooden Thud & Capture)
// ============================================================
let soundEnabled = true;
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
    osc.frequency.setValueAtTime(type === 'capture' ? 225 : type === 'select' ? 190 : 155, now);
    osc.frequency.exponentialRampToValueAtTime(type === 'select' ? 88 : 44, now + (type === 'select' ? 0.045 : 0.09));
    oscGain.gain.setValueAtTime(type === 'capture' ? 0.6 : type === 'select' ? 0.22 : 0.44, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(oscGain);
    oscGain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.1);

    const dur = type === 'select' ? 0.022 : 0.048;
    const bufferSize = Math.floor(audioCtx.sampleRate * dur);
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
    const noise = audioCtx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(type === 'capture' ? 1240 : 810, now);
    filter.Q.setValueAtTime(2.8, now);
    const noiseGain = audioCtx.createGain();
    noiseGain.gain.setValueAtTime(type === 'capture' ? 0.72 : type === 'select' ? 0.2 : 0.42, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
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

// ============================================================
// Ultra-Realistic 3D-Shaded Staunton Wooden Pieces
// (Uses shared <defs> sprite in index.html — no duplicate IDs)
// ============================================================
function getStauntonPieceSVG(color, type) {
  const isWhite = color === 'w';
  const body = isWhite ? 'url(#realBoxwood)' : 'url(#realEbony)';
  const collar = isWhite ? 'url(#boxwoodCollar)' : 'url(#ebonyCollar)';
  const stroke = isWhite ? '#4d2f12' : '#090503';
  const highlight = isWhite ? 'rgba(255, 252, 240, 0.88)' : 'rgba(182, 142, 110, 0.48)';
  const shade = isWhite ? 'rgba(122, 74, 26, 0.45)' : 'rgba(0, 0, 0, 0.78)';

  // Thicker green baize tournament felt base edge
  const pedestal = `
    <ellipse cx="22.5" cy="40.9" rx="14.2" ry="2.2" fill="#092412" />
    <path d="M8.5 39.2 C8.5 41.3, 36.5 41.3, 36.5 39.2 L35.8 37.8 H9.2 Z" fill="url(#baizeFelt)" stroke="#082010" stroke-width="0.65" />
    <path d="M9.1 38.6 C9.1 36.1, 12.2 35.1, 22.5 35.1 C32.8 35.1, 35.9 36.1, 35.9 38.6 Z" fill="${collar}" stroke="${stroke}" stroke-width="1.25" />
    <ellipse cx="22.5" cy="35.1" rx="11.6" ry="1.9" fill="${body}" stroke="${stroke}" stroke-width="1.05" />
    <path d="M12.5 35.2 A10.5 1.8 0 0 1 25 33.8" fill="none" stroke="${highlight}" stroke-width="0.9" stroke-linecap="round" opacity="0.65" />
  `;

  const shapes = {
    P: `${pedestal}
      <path d="M14.2 35 C15.2 28.8, 18.2 24.8, 19.1 21 H25.9 C26.8 24.8, 29.8 28.8, 30.8 35 Z" fill="${body}" stroke="${stroke}" stroke-width="1.3" />
      <path d="M17.2 34 C17.8 29, 19.4 25.5, 20.1 22" fill="none" stroke="${highlight}" stroke-width="1.2" stroke-linecap="round" opacity="0.55" />
      <ellipse cx="22.5" cy="20.7" rx="6.6" ry="1.85" fill="${collar}" stroke="${stroke}" stroke-width="1.15" />
      <circle cx="22.5" cy="14" r="5.7" fill="${body}" stroke="${stroke}" stroke-width="1.3" />
      <path d="M19.2 11.7 A3.7 3.7 0 0 1 23 10.1" fill="none" stroke="${highlight}" stroke-width="1.4" stroke-linecap="round" />`,

    R: `${pedestal}
      <path d="M13.2 35 L15.4 18 H29.6 L31.8 35 Z" fill="${body}" stroke="${stroke}" stroke-width="1.3" />
      <path d="M16.2 33.8 L17.6 19.2" fill="none" stroke="${highlight}" stroke-width="1.3" stroke-linecap="round" opacity="0.55" />
      <path d="M28.6 33.8 L27.4 19.2" fill="none" stroke="${shade}" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />
      <ellipse cx="22.5" cy="18.1" rx="7.9" ry="1.8" fill="${collar}" stroke="${stroke}" stroke-width="1.15" />
      <path d="M13 17.8 L12 10.2 H16.2 V13.2 H19.6 V10.2 H25.4 V13.2 H28.8 V10.2 H33 L32 17.8 Z" fill="${body}" stroke="${stroke}" stroke-width="1.3" stroke-linejoin="round" />
      <line x1="13.8" y1="15.8" x2="31.2" y2="15.8" stroke="${shade}" stroke-width="0.9" opacity="0.65" />`,

    N: `${pedestal}
      <path d="M13.4 35 C13.5 28.2, 16.4 23.8, 18.8 20.8 C15.8 19.8, 12.4 20.6, 11.2 17.6 C10.2 14.8, 14 10.5, 17.4 8.5 L16.2 5.2 L21.5 7.2 C27.2 7.2, 32.8 12.6, 32.8 22 C32.8 27.8, 30.6 31.8, 31.6 35 Z" fill="${body}" stroke="${stroke}" stroke-width="1.3" stroke-linejoin="round" />
      <circle cx="17.1" cy="12.9" r="1.2" fill="${stroke}" />
      <path d="M12.6 17.2 C13.5 16.9, 14.5 16.8, 15.2 17.2" stroke="${stroke}" stroke-width="0.95" stroke-linecap="round" />
      <path d="M18.8 20.8 C21.2 20.5, 23 18.9, 23.5 17.1" fill="none" stroke="${shade}" stroke-width="1.25" stroke-linecap="round" />
      <path d="M23.5 9.6 C27.6 11.8, 29.8 17.2, 29.6 25" fill="none" stroke="${highlight}" stroke-width="1.35" stroke-linecap="round" />
      <path d="M21 7.6 C23.5 9.2, 25 12, 25.4 14.8" fill="none" stroke="${shade}" stroke-width="0.9" opacity="0.55" />`,

    B: `${pedestal}
      <path d="M13.8 35 C15 29.2, 17.8 25.8, 18.8 22.5 H26.2 C27.2 25.8, 30 29.2, 31.2 35 Z" fill="${body}" stroke="${stroke}" stroke-width="1.3" />
      <ellipse cx="22.5" cy="22.3" rx="7" ry="1.8" fill="${collar}" stroke="${stroke}" stroke-width="1.15" />
      <path d="M16.4 22.1 C14.3 16, 17.4 10, 22.5 7.5 C27.6 10, 30.7 16, 28.6 22.1 Z" fill="${body}" stroke="${stroke}" stroke-width="1.3" />
      <path d="M24.2 10.6 L26.9 15.3" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" />
      <path d="M18.7 18.5 C17.6 14.8, 19.2 11.4, 21.6 9.5" fill="none" stroke="${highlight}" stroke-width="1.3" stroke-linecap="round" />
      <circle cx="22.5" cy="5.7" r="2.15" fill="${collar}" stroke="${stroke}" stroke-width="1.2" />`,

    Q: `${pedestal}
      <path d="M12.8 35 L9.5 14.6 L15.7 21.6 L22.5 11.1 L29.3 21.6 L35.5 14.6 L32.2 35 Z" fill="${body}" stroke="${stroke}" stroke-width="1.3" stroke-linejoin="round" />
      <ellipse cx="22.5" cy="30.6" rx="9.5" ry="1.75" fill="${collar}" stroke="${stroke}" stroke-width="1.1" />
      <ellipse cx="22.5" cy="25.6" rx="8.1" ry="1.5" fill="${collar}" stroke="${stroke}" stroke-width="0.95" opacity="0.85" />
      <path d="M16.8 34 L14.5 19" fill="none" stroke="${highlight}" stroke-width="1.1" stroke-linecap="round" opacity="0.55" />
      <circle cx="9.5" cy="13" r="1.75" fill="${collar}" stroke="${stroke}" stroke-width="1.15" />
      <circle cx="15.8" cy="10.2" r="1.5" fill="${collar}" stroke="${stroke}" stroke-width="1.1" />
      <circle cx="22.5" cy="9.1" r="2.05" fill="${collar}" stroke="${stroke}" stroke-width="1.15" />
      <circle cx="29.2" cy="10.2" r="1.5" fill="${collar}" stroke="${stroke}" stroke-width="1.1" />
      <circle cx="35.5" cy="13" r="1.75" fill="${collar}" stroke="${stroke}" stroke-width="1.15" />`,

    K: `${pedestal}
      <path d="M12.8 35 L11.8 18.8 C11.8 14.8, 17 13.5, 22.5 13.5 C28 13.5, 33.2 14.8, 33.2 18.8 L32.2 35 Z" fill="${body}" stroke="${stroke}" stroke-width="1.3" />
      <ellipse cx="22.5" cy="30.6" rx="9.5" ry="1.75" fill="${collar}" stroke="${stroke}" stroke-width="1.1" />
      <ellipse cx="22.5" cy="18.6" rx="10.1" ry="1.7" fill="${collar}" stroke="${stroke}" stroke-width="1.1" />
      <path d="M16.2 33.8 L15.5 20.4" fill="none" stroke="${highlight}" stroke-width="1.2" stroke-linecap="round" opacity="0.55" />
      <path d="M21 4 H24 V7.2 H27.2 V10 H24 V13.6 H21 V10 H17.8 V7.2 H21 Z" fill="${collar}" stroke="${stroke}" stroke-width="1.2" stroke-linejoin="round" />`
  };

  return `<svg class="staunton-piece" viewBox="0 0 45 44" xmlns="http://www.w3.org/2000/svg">${shapes[type]}</svg>`;
}

// ============================================================
// Game State & Room Actions
// ============================================================
const lobbyScreen = document.getElementById('lobby-screen');
const gameScreen = document.getElementById('game-screen');
const lobbyError = document.getElementById('lobby-error');
function showError(msg) { lobbyError.textContent = msg; lobbyError.classList.remove('hidden'); }

let myRoomId = null;
let mySide = null;
let myName = '';
let gameState = null;
let selectedSquare = null;
let legalTargets = [];
let epTargets = new Set();
let epVictimSquares = new Set();
let localChess = new Chess();
let speakingMembers = new Set();

// Voice state
let localStream = null;
let isMicJoined = false;
let isMicMuted = false;
let micAudioCtx = null;
let micAnalyser = null;
let micMonitorTimer = null;
let lastLocalSpeaking = false;
let silenceSince = 0;
const peers = {};
const peerStates = {};
const peerNames = {};
const pendingCandidates = {};
const makingOffer = {};
const rtcConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ]
};

function requireConnection() {
  if (!socket || !socket.connected) {
    showError('Not connected to Game Server. Check your Server URL above.');
    serverBar.classList.remove('hidden');
    return false;
  }
  return true;
}

// Create Team Mode Waiting Lobby
document.getElementById('btn-create-team-room').addEventListener('click', () => {
  if (!requireConnection()) return;
  const playerName = playerNameInput.value.trim();
  const teamName = createTeamInput.value.trim() || 'Royal Knights';
  if (!playerName) return showError('Please enter your Player Callsign first.');
  saveIdentityInputs(playerName, teamName);
  socket.emit('create_room', { playerName, teamName, mode: 'team', teamSize: selectedTeamSize, botDifficulty: selectedAiDiff }, (res) => {
    if (res.error) return showError(res.error);
    myName = playerName; myRoomId = res.roomId; mySide = res.side;
    enterArena(res.state);
    showToast(`Team Lobby ${myRoomId} created! Share the ID with friends.`);
  });
});

// Start Solo Match vs Computer AI
document.getElementById('btn-start-ai-room').addEventListener('click', () => {
  if (!requireConnection()) return;
  const playerName = playerNameInput.value.trim();
  const teamName = aiTeamInput.value.trim() || `${playerName}'s Club`;
  if (!playerName) return showError('Please enter your Player Callsign first.');
  saveIdentityInputs(playerName, teamName);
  socket.emit('create_room', { playerName, teamName, mode: 'ai', botDifficulty: selectedAiDiff }, (res) => {
    if (res.error) return showError(res.error);
    myName = playerName; myRoomId = res.roomId; mySide = res.side;
    enterArena(res.state);
    showToast(`Playing vs ${selectedAiDiff === 'hard' ? 'Difficult' : selectedAiDiff === 'easy' ? 'Easy' : 'Moderate'} AI!`);
  });
});

// Join Existing Table by 6-Digit ID
document.getElementById('btn-join-room').addEventListener('click', () => {
  if (!requireConnection()) return;
  const playerName = playerNameInput.value.trim();
  const roomId = document.getElementById('join-room-id').value.trim().toUpperCase();
  const teamName = document.getElementById('join-team-name').value.trim();
  const preferredSide = document.querySelector('input[name="side-choice"]:checked').value;
  if (!playerName) return showError('Please enter your Player Callsign first.');
  if (!roomId || roomId.length < 4) return showError('Enter a valid 6-digit Table ID.');
  saveIdentityInputs(playerName, teamName);
  socket.emit('join_room', { roomId, playerName, teamName, preferredSide }, (res) => {
    if (res.error) return showError(res.error);
    myName = playerName; myRoomId = res.roomId; mySide = res.side;
    enterArena(res.state);
    showToast(`Joined ${res.side === 'w' ? 'White' : 'Black'} Squad on table ${res.roomId}!`);
  });
});

function enterArena(state) {
  lobbyScreen.classList.remove('active');
  gameScreen.classList.add('active');
  document.getElementById('chat-messages').innerHTML = '';
  document.getElementById('display-room-id').textContent = myRoomId;
  document.getElementById('waiting-room-id').textContent = myRoomId;
  document.getElementById('voice-warning').classList.add('hidden');
  selectedSquare = null;
  legalTargets = [];
  epTargets = new Set();
  epVictimSquares = new Set();
  renderCoordinates();
  updateGameState(state);
}

function leaveArenaToLobby() {
  leaveVoice();
  if (socket && socket.connected && myRoomId) {
    socket.emit('leave_room');
  }
  myRoomId = null;
  mySide = null;
  gameState = null;
  selectedSquare = null;
  legalTargets = [];
  epTargets = new Set();
  epVictimSquares = new Set();
  speakingMembers.clear();
  document.getElementById('gameover-modal').classList.add('hidden');
  gameScreen.classList.remove('active');
  lobbyScreen.classList.add('active');
}

document.getElementById('btn-leave-room').addEventListener('click', leaveArenaToLobby);

function renderCoordinates() {
  const files = mySide === 'b' ? ['H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'] : ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const ranks = mySide === 'b' ? ['1', '2', '3', '4', '5', '6', '7', '8'] : ['8', '7', '6', '5', '4', '3', '2', '1'];
  ['files-top', 'files-bottom'].forEach((id) => {
    document.getElementById(id).innerHTML = files.map((f) => `<span>${f}</span>`).join('');
  });
  ['ranks-left', 'ranks-right'].forEach((id) => {
    document.getElementById(id).innerHTML = ranks.map((r) => `<span>${r}</span>`).join('');
  });
}

// Copy ID & Share Invite Link
async function copyRoomId() {
  if (!myRoomId) return;
  const ok = await copyTextSafe(myRoomId);
  showToast(ok ? `Table ID ${myRoomId} copied!` : `Table ID: ${myRoomId}`);
}

async function shareInviteLink() {
  if (!myRoomId) return;
  const baseUrl = isNativeCapacitor ? currentServerUrl : window.location.origin;
  const inviteUrl = `${baseUrl}/?room=${encodeURIComponent(myRoomId)}`;
  if (navigator.share) {
    try {
      await navigator.share({
        title: 'Team Commander Chess',
        text: `Join my Team Commander Chess table (ID: ${myRoomId})!`,
        url: inviteUrl
      });
      return;
    } catch (e) {}
  }
  const ok = await copyTextSafe(inviteUrl);
  showToast(ok ? 'Invite link copied! Send it to your friends.' : `Invite: ${inviteUrl}`);
}

document.getElementById('copy-room-btn').addEventListener('click', copyRoomId);
document.getElementById('btn-wait-copy').addEventListener('click', copyRoomId);
document.getElementById('btn-share-invite').addEventListener('click', shareInviteLink);
document.getElementById('btn-wait-share').addEventListener('click', shareInviteLink);

document.getElementById('btn-wait-switch').addEventListener('click', () => {
  if (!mySide) return;
  const targetSide = mySide === 'w' ? 'b' : 'w';
  socket.emit('switch_side', { targetSide }, async (res) => {
    if (res && res.error) return showToast(res.error);
    mySide = targetSide;
    closeAllPeerConnections();
    renderCoordinates();
    if (isMicJoined && res && Array.isArray(res.peers)) {
      for (const peer of res.peers) {
        peerNames[peer.id] = peer.name;
        await createPeerConnection(peer.id, true);
      }
    }
    showToast(`Switched to ${mySide === 'w' ? 'White' : 'Black'} Squad!`);
  });
});

document.getElementById('btn-start-vs-ai-now').addEventListener('click', () => {
  const difficulty = document.getElementById('waiting-ai-diff').value;
  socket.emit('start_vs_ai', { difficulty }, (res) => {
    if (res && res.error) return showToast(res.error);
    showToast(`Starting match vs ${difficulty === 'hard' ? 'Difficult' : difficulty === 'easy' ? 'Easy' : 'Moderate'} AI!`);
  });
});

document.getElementById('live-bot-difficulty').addEventListener('change', (e) => {
  socket.emit('set_bot_difficulty', { difficulty: e.target.value });
  showToast(`AI strength updated.`);
});

// ============================================================
// Socket Event Bindings
// ============================================================
function bindSocketEvents() {
  socket.on('room_updated', (state) => updateGameState(state));

  socket.on('team_suggestions_updated', ({ suggestions }) => {
    if (!gameState) return;
    gameState.suggestions = suggestions;
    renderSuggestions();
    renderGhostArrows();
  });

  socket.on('captain_changed', ({ newCaptainName }) => {
    showToast(`👑 ${newCaptainName} is now Team Captain!`);
  });

  socket.on('move_executed', ({ move, state, ratingSummary }) => {
    selectedSquare = null;
    legalTargets = [];
    epTargets = new Set();
    epVictimSquares = new Set();
    playWoodSound(move && move.captured ? 'capture' : 'move');
    triggerHaptic(move && move.captured ? 'HEAVY' : 'MEDIUM');
    animateAndUpdate(move, state);
    if (move && move.flags && move.flags.includes('e')) {
      showToast('En Passant! Pawn captured in passing.', 3200);
    }
    if (state.isGameOver) showGameOverModal(state, ratingSummary);
  });

  socket.on('team_chat_message', (msg) => {
    const box = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = 'chat-msg';
    div.innerHTML = `${msg.isCaptain ? '<span class="cap-tag">[CAP]</span> ' : ''}<strong>${escapeHtml(msg.sender)}:</strong> ${escapeHtml(msg.text)}<span class="chat-time">${escapeHtml(msg.time || '')}</span>`;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  });

  // Single-initiator rule: newcomer calls createPeerConnection(peer, true) from voice_join callback.
  // Existing teammates only prepare a passive peer slot here to avoid SDP glare!
  socket.on('voice_peer_joined', async ({ peerId, peerName }) => {
    if (!isMicJoined || peerId === socket.id) return;
    if (peerName) peerNames[peerId] = peerName;
    await createPeerConnection(peerId, false);
  });

  socket.on('voice_speaking_update', ({ memberId, speaking }) => {
    if (speaking) speakingMembers.add(memberId);
    else speakingMembers.delete(memberId);
    const row = document.querySelector(`.member-item[data-member-id="${memberId}"]`);
    if (row) row.classList.toggle('speaking', speaking);
  });

  socket.on('webrtc_signal', async ({ senderId, senderName, signal }) => {
    if (!isMicJoined || !senderId || !signal) return;
    if (senderName) peerNames[senderId] = senderName;
    const pc = await createPeerConnection(senderId, false);
    const polite = socket.id < senderId;

    try {
      if (signal.sdp) {
        const desc = new RTCSessionDescription(signal.sdp);
        const offerCollision = desc.type === 'offer' && (makingOffer[senderId] || pc.signalingState !== 'stable');
        if (offerCollision && !polite) {
          // Impolite peer keeps its own pending offer
          return;
        }
        if (offerCollision && polite) {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(desc);
        await flushPendingCandidates(senderId, pc);

        if (desc.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('webrtc_signal', { targetId: senderId, signal: { sdp: pc.localDescription } });
        }
      } else if (signal.candidate) {
        const candidate = new RTCIceCandidate(signal.candidate);
        if (pc.remoteDescription && pc.remoteDescription.type) {
          try { await pc.addIceCandidate(candidate); } catch (e) {}
        } else {
          if (!pendingCandidates[senderId]) pendingCandidates[senderId] = [];
          pendingCandidates[senderId].push(candidate);
        }
      }
    } catch (err) {
      console.warn('WebRTC signal error:', err);
    }
  });

  socket.on('voice_peer_left', ({ peerId }) => {
    speakingMembers.delete(peerId);
    cleanupPeer(peerId);
    const row = document.querySelector(`.member-item[data-member-id="${peerId}"]`);
    if (row) row.classList.remove('speaking');
  });
}

function isMyCaptain() {
  return Boolean(gameState && mySide && socket && gameState.teams[mySide].captainId === socket.id);
}

// ============================================================
// Smooth Sliding Piece Animation + Rendering
// ============================================================
function squareToGridIndex(sqName) {
  const file = sqName.charCodeAt(0) - 97;
  const rank = 8 - parseInt(sqName[1], 10);
  return {
    col: mySide === 'b' ? 7 - file : file,
    row: mySide === 'b' ? 7 - rank : rank
  };
}

function animateAndUpdate(move, nextState) {
  if (!move || !move.from || !move.to) {
    updateGameState(nextState);
    return;
  }

  const inset = document.getElementById('board-felt-inset');
  const animLayer = document.getElementById('piece-anim-layer');
  const size = inset.clientWidth;
  if (!size) {
    updateGameState(nextState);
    return;
  }

  const sqSize = size / 8;
  const movesToAnimate = [{ from: move.from, to: move.to, color: move.color, piece: move.piece.toUpperCase() }];

  // Animate castling rook too!
  if (move.flags && (move.flags.includes('k') || move.flags.includes('q'))) {
    const rankNum = move.color === 'w' ? '1' : '8';
    if (move.flags.includes('k')) movesToAnimate.push({ from: `h${rankNum}`, to: `f${rankNum}`, color: move.color, piece: 'R' });
    if (move.flags.includes('q')) movesToAnimate.push({ from: `a${rankNum}`, to: `d${rankNum}`, color: move.color, piece: 'R' });
  }

  // Capture fade-out animation for En Passant victim pawn on the adjacent square
  let epVictimGhost = null;
  if (move.flags && move.flags.includes('e')) {
    const victimSq = `${move.to[0]}${move.from[1]}`;
    const victimPos = squareToGridIndex(victimSq);
    const victimColor = move.color === 'w' ? 'b' : 'w';
    epVictimGhost = {
      color: victimColor,
      left: victimPos.col * sqSize,
      top: victimPos.row * sqSize
    };
  }

  updateGameState(nextState);

  if (epVictimGhost) {
    const vEl = document.createElement('div');
    vEl.className = 'anim-piece anim-victim-fade';
    vEl.style.width = `${sqSize}px`;
    vEl.style.height = `${sqSize}px`;
    vEl.style.left = `${epVictimGhost.left}px`;
    vEl.style.top = `${epVictimGhost.top}px`;
    vEl.innerHTML = getStauntonPieceSVG(epVictimGhost.color, 'P');
    animLayer.appendChild(vEl);
    requestAnimationFrame(() => {
      vEl.style.opacity = '0';
      vEl.style.transform = 'scale(0.55) translateY(-10px)';
    });
    setTimeout(() => vEl.remove(), 270);
  }

  // Temporarily hide destination pieces during slide
  movesToAnimate.forEach((m) => {
    const destEl = document.querySelector(`.square[data-square="${m.to}"] .staunton-piece`);
    if (destEl) destEl.style.visibility = 'hidden';

    const fromPos = squareToGridIndex(m.from);
    const toPos = squareToGridIndex(m.to);
    const ghost = document.createElement('div');
    ghost.className = 'anim-piece';
    ghost.style.width = `${sqSize}px`;
    ghost.style.height = `${sqSize}px`;
    ghost.style.left = `${fromPos.col * sqSize}px`;
    ghost.style.top = `${fromPos.row * sqSize}px`;
    ghost.innerHTML = getStauntonPieceSVG(m.color, m.piece);
    animLayer.appendChild(ghost);

    const dx = (toPos.col - fromPos.col) * sqSize;
    const dy = (toPos.row - fromPos.row) * sqSize;
    requestAnimationFrame(() => {
      ghost.style.transform = `translate(${dx}px, ${dy}px)`;
    });

    setTimeout(() => {
      ghost.remove();
      const updatedDest = document.querySelector(`.square[data-square="${m.to}"] .staunton-piece`);
      if (updatedDest) updatedDest.style.visibility = 'visible';
    }, 280);
  });
}

function updateGameState(state) {
  gameState = state;
  localChess.load(state.fen);

  // Waiting lobby banner
  const waitingBanner = document.getElementById('waiting-banner');
  const isWaiting = state.status === 'waiting';
  waitingBanner.classList.toggle('hidden', !isWaiting);
  if (isWaiting) {
    document.getElementById('waiting-room-id').textContent = state.roomId;
    document.getElementById('waiting-format-pill').textContent =
      state.teamSize === 'open' ? 'Open Squad' : `${state.teamSize} Format`;
    document.getElementById('waiting-ai-diff').value = state.botDifficulty;
    document.getElementById('btn-start-vs-ai-now').classList.toggle('hidden', !isMyCaptain());
  }

  // Turn banner
  const turnBanner = document.getElementById('turn-banner');
  const activeTeam = state.teams[state.turn];
  if (state.isGameOver) {
    turnBanner.textContent = `OVER: ${(state.endReason || 'END').toUpperCase()}`;
    turnBanner.style.background = '#7f1d1d';
  } else if (isWaiting) {
    turnBanner.textContent = 'WAITING FOR SQUAD…';
    turnBanner.style.background = '#5c3c10';
  } else if (activeTeam.isBot) {
    turnBanner.textContent = '🤖 AI THINKING…';
    turnBanner.style.background = '#3b2414';
  } else {
    const isOurTurn = state.turn === mySide;
    turnBanner.textContent = isOurTurn ? (state.inCheck ? '⚠️ YOUR TURN (CHECK!)' : 'YOUR TURN') : 'OPPONENT TURN';
    turnBanner.style.background = state.inCheck && isOurTurn ? '#8b1f1f' : (isOurTurn ? '#1a5126' : '#2b1b11');
  }

  // Bot difficulty bar
  const botBar = document.getElementById('bot-control-bar');
  if (state.teams.b.isBot) {
    botBar.classList.remove('hidden');
    document.getElementById('live-bot-difficulty').value = state.botDifficulty;
  } else {
    botBar.classList.add('hidden');
  }

  // Auto-detect if En Passant is legally available on our turn!
  const availableEpMoves = (!isWaiting && !state.isGameOver && state.turn === mySide)
    ? localChess.moves({ verbose: true }).filter((m) => m.flags && m.flags.includes('e'))
    : [];

  // Role banner
  const roleBanner = document.getElementById('role-banner');
  const captain = isMyCaptain();
  const sideLabel = mySide === 'w' ? 'WHITE' : 'BLACK';
  if (isWaiting) {
    roleBanner.innerHTML = `<strong>${sideLabel} ${captain ? 'CAPTAIN 👑' : 'ADVISOR 🎯'}</strong> — Share ID <strong>${escapeHtml(state.roomId)}</strong> with friends or start vs AI.`;
    document.getElementById('move-instruction').textContent = 'Waiting for opponent squad…';
  } else if (availableEpMoves.length > 0) {
    const ep = availableEpMoves[0];
    roleBanner.innerHTML = `<strong>⚡ EN PASSANT AVAILABLE!</strong> — Tap your pawn on <strong>${ep.from.toUpperCase()}</strong> and capture onto <strong>${ep.to.toUpperCase()} (EP)</strong>!`;
    document.getElementById('move-instruction').textContent = `En Passant: ${ep.from}→${ep.to} (this turn only!).`;
  } else if (captain) {
    roleBanner.innerHTML = `<strong>${sideLabel} CAPTAIN 👑</strong> — Play the official move or accept a teammate's suggestion.`;
    document.getElementById('move-instruction').textContent = 'Tap a piece & square to play OFFICIAL move.';
  } else {
    roleBanner.innerHTML = `<strong>${sideLabel} ADVISOR 🎯</strong> — Suggest moves via brass arrows & discuss in voice.`;
    document.getElementById('move-instruction').textContent = 'Tap a piece & square to suggest for Captain.';
  }

  // Rematch button
  const rematchBtn = document.getElementById('btn-rematch');
  const modalRematch = document.getElementById('btn-modal-rematch');
  const canRematch = state.isGameOver && captain;
  rematchBtn.classList.toggle('hidden', !canRematch);
  modalRematch.classList.toggle('hidden', !canRematch);

  renderTeams();
  renderCapturedPieces();
  renderBoard();
  renderPgnStrip();
  renderSuggestions();
  renderGhostArrows();
}

function formatRankBadge(tier, rating, isBot = false) {
  if (isBot) return `<span class="rank-pill">🤖 AI • ${rating}</span>`;
  if (!tier || rating == null) return `<span class="rank-pill">OPEN</span>`;
  return `<span class="rank-pill tier-${tier.slug}">${tier.icon} ${tier.name} • ${rating}</span>`;
}

function renderTeams() {
  ['w', 'b'].forEach((side) => {
    const team = gameState.teams[side];
    document.getElementById(`name-team-${side}`).textContent = team.name;
    const rankEl = document.getElementById(`rank-team-${side}`);
    if (team.isWaiting) {
      rankEl.outerHTML = `<div class="rank-pill" id="rank-team-${side}">WAITING</div>`;
    } else if (team.isBot) {
      rankEl.outerHTML = `<div class="rank-pill" id="rank-team-${side}">🤖 AI • ${team.rating}</div>`;
    } else {
      const tier = team.tier || { name: 'Silver', icon: '🥈', slug: 'silver' };
      rankEl.outerHTML = `<div class="rank-pill tier-${tier.slug}" id="rank-team-${side}">${tier.icon} ${tier.name} • ${team.rating}</div>`;
    }

    const ul = document.getElementById(`members-${side}`);
    ul.innerHTML = '';

    if (team.isWaiting || team.members.length === 0) {
      const li = document.createElement('li');
      li.className = 'waiting-slot';
      li.textContent = 'Waiting for players to join this squad…';
      ul.appendChild(li);
      return;
    }

    team.members.forEach((m) => {
      const li = document.createElement('li');
      const isSpeaking = speakingMembers.has(m.id) || m.speaking;
      li.className = `member-item${isSpeaking ? ' speaking' : ''}`;
      li.dataset.memberId = m.id;

      const capTag = m.isBot ? '<span class="captain-badge">AI</span>' : (m.isCaptain ? '<span class="captain-badge">CAP</span>' : '');
      const isMe = socket && m.id === socket.id;
      const icon = m.isBot ? '🤖' : (!m.inVoice ? '🎧' : (m.muted ? '🔇' : '🎙️'));
      const tier = m.tier || { name: 'Silver', icon: '🥈', slug: 'silver' };

      const canCrown = !m.isBot && side === mySide && isMyCaptain() && !m.isCaptain;
      const passCrownBtn = canCrown
        ? `<button class="btn brass-btn xs" onclick="transferCaptain('${m.id}')">👑 Pass Crown</button>`
        : '';

      li.innerHTML = `
        <div class="member-row-top">
          <div class="member-name-wrap">
            <span class="voice-icon">${icon}</span>
            <span class="member-name-text">${escapeHtml(m.name)}${isMe ? ' (You)' : ''}</span>
            ${capTag}
          </div>
          ${passCrownBtn}
        </div>
        <div class="member-row-bottom">
          <span class="tier-chip tier-${tier.slug}">${tier.icon} ${tier.name} • ${m.rating}</span>
          <span style="font-size:10.5px;color:#a88e74;">${m.wins || 0}W-${m.losses || 0}L</span>
        </div>
      `;
      ul.appendChild(li);
    });
  });
}

window.transferCaptain = (targetMemberId) => {
  socket.emit('transfer_captain', { targetMemberId }, (res) => {
    if (res && res.error) showToast(res.error);
  });
};

function renderCapturedPieces() {
  const startCounts = { P: 8, R: 2, N: 2, B: 2, Q: 1 };
  const current = { w: { P: 0, R: 0, N: 0, B: 0, Q: 0 }, b: { P: 0, R: 0, N: 0, B: 0, Q: 0 } };
  localChess.board().forEach((row) => row.forEach((sq) => { if (sq && sq.type !== 'k') current[sq.color][sq.type.toUpperCase()] += 1; }));
  const symbolsW = { P: '♙', R: '♖', N: '♘', B: '♗', Q: '♕' };
  const symbolsB = { P: '♟', R: '♜', N: '♞', B: '♝', Q: '♛' };
  let byW = '', byB = '';
  ['Q', 'R', 'B', 'N', 'P'].forEach((t) => {
    byW += symbolsB[t].repeat(Math.max(0, startCounts[t] - current.b[t]));
    byB += symbolsW[t].repeat(Math.max(0, startCounts[t] - current.w[t]));
  });
  document.getElementById('captured-by-w').innerHTML = byW
    ? `<span style="color:#d9a75a;font-size:10.5px;margin-right:4px;">Captured:</span><span style="color:#c4a88e;">${byW}</span>`
    : `<span style="color:#755840;font-size:10.5px;">No captures yet</span>`;
  document.getElementById('captured-by-b').innerHTML = byB
    ? `<span style="color:#d9a75a;font-size:10.5px;margin-right:4px;">Captured:</span><span style="color:#edd4a6;">${byB}</span>`
    : `<span style="color:#755840;font-size:10.5px;">No captures yet</span>`;
}

function renderBoard() {
  const boardEl = document.getElementById('chessboard');
  boardEl.innerHTML = '';
  const board = localChess.board();
  const lastMove = gameState.lastMove || (gameState.history.length > 0 ? gameState.history[gameState.history.length - 1] : null);
  const kingInCheck = localChess.in_check();
  const turnColor = localChess.turn();
  const ranks = mySide === 'b' ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const files = mySide === 'b' ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const epReadyFrom = (gameState && gameState.status === 'active' && !gameState.isGameOver && turnColor === mySide)
    ? new Set(localChess.moves({ verbose: true }).filter((m) => m.flags && m.flags.includes('e')).map((m) => m.from))
    : new Set();

  ranks.forEach((r) => files.forEach((c) => {
    const sqName = String.fromCharCode(97 + c) + (8 - r);
    const sqDiv = document.createElement('div');
    sqDiv.className = `square ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
    sqDiv.dataset.square = sqName;
    const piece = board[r][c];
    if (piece) sqDiv.classList.add('has-piece');
    if (epReadyFrom.has(sqName) && !selectedSquare) sqDiv.classList.add('ep-ready');
    if (selectedSquare === sqName) sqDiv.classList.add('selected');
    if (legalTargets.includes(sqName)) sqDiv.classList.add('legal');
    if (epTargets.has(sqName)) sqDiv.classList.add('en-passant');
    if (epVictimSquares.has(sqName)) sqDiv.classList.add('ep-victim');
    if (lastMove && (lastMove.from === sqName || lastMove.to === sqName)) sqDiv.classList.add('last-move');
    if (kingInCheck && piece && piece.type === 'k' && piece.color === turnColor) sqDiv.classList.add('in-check');
    if (piece) sqDiv.innerHTML = getStauntonPieceSVG(piece.color, piece.type.toUpperCase());
    sqDiv.addEventListener('click', () => onSquareClick(sqName));
    boardEl.appendChild(sqDiv);
  }));
}

function renderPgnStrip() {
  const container = document.getElementById('pgn-moves');
  const history = gameState.history || [];
  if (history.length === 0) {
    container.innerHTML = `<span class="pgn-empty">Opening position — moves will record here…</span>`;
    return;
  }
  let html = '';
  for (let i = 0; i < history.length; i += 2) {
    const moveNum = Math.floor(i / 2) + 1;
    const wMove = history[i];
    const bMove = history[i + 1];
    const wLatest = i === history.length - 1 ? ' latest' : '';
    const bLatest = i + 1 === history.length - 1 ? ' latest' : '';
    const wEp = wMove.flags && wMove.flags.includes('e') ? '<span class="ep-tag">e.p.</span>' : '';
    const bEp = bMove && bMove.flags && bMove.flags.includes('e') ? '<span class="ep-tag">e.p.</span>' : '';
    html += `<span class="pgn-pair"><span class="pgn-num">${moveNum}.</span><span class="pgn-san${wLatest}">${escapeHtml(wMove.san)}${wEp}</span>${bMove ? `<span class="pgn-san${bLatest}">${escapeHtml(bMove.san)}${bEp}</span>` : ''}</span>`;
  }
  container.innerHTML = html;
  container.scrollLeft = container.scrollWidth;
}

function onSquareClick(sqName) {
  if (!gameState || gameState.isGameOver) return;
  if (gameState.status === 'waiting') {
    showToast('Waiting for opponent squad! Share Table ID or click Start vs AI.');
    return;
  }
  if (gameState.turn !== mySide) return;

  const piece = localChess.get(sqName);
  if (selectedSquare && legalTargets.includes(sqName)) {
    if (isMyCaptain()) {
      socket.emit('captain_play_move', { from: selectedSquare, to: sqName, promotion: 'q' }, (res) => {
        if (res && res.error) showToast(res.error);
      });
    } else {
      socket.emit('suggest_move', { from: selectedSquare, to: sqName, promotion: 'q' });
      playWoodSound('select');
      triggerHaptic('LIGHT');
      showToast('Move suggestion sent to Captain!');
    }
    selectedSquare = null;
    legalTargets = [];
    epTargets = new Set();
    epVictimSquares = new Set();
    renderBoard();
    return;
  }
  if (piece && piece.color === mySide) {
    selectedSquare = sqName;
    const moves = localChess.moves({ square: sqName, verbose: true });
    legalTargets = moves.map((m) => m.to);
    epTargets = new Set(moves.filter((m) => m.flags && m.flags.includes('e')).map((m) => m.to));
    epVictimSquares = new Set(
      moves.filter((m) => m.flags && m.flags.includes('e')).map((m) => `${m.to[0]}${m.from[1]}`)
    );
    playWoodSound('select');
    triggerHaptic('LIGHT');
    if (epTargets.size > 0) {
      showToast('En Passant available! Capture diagonally onto EP.');
    }
  } else {
    selectedSquare = null;
    legalTargets = [];
    epTargets = new Set();
    epVictimSquares = new Set();
  }
  renderBoard();
}

// ============================================================
// Grouped Move Suggestions with Vote Counts & Brass Arrows
// ============================================================
function groupSuggestions(suggestions) {
  const map = new Map();
  (suggestions || []).forEach((s) => {
    const key = `${s.from}-${s.to}-${s.promotion || 'q'}`;
    if (!map.has(key)) {
      map.set(key, {
        from: s.from,
        to: s.to,
        san: s.san,
        promotion: s.promotion || 'q',
        voters: [],
        voterIds: []
      });
    }
    const entry = map.get(key);
    entry.voters.push(s.playerName);
    entry.voterIds.push(s.playerId);
  });
  return Array.from(map.values()).sort((a, b) => b.voters.length - a.voters.length);
}

function renderSuggestions() {
  const listEl = document.getElementById('suggestions-list');
  const raw = gameState.turn === mySide ? (gameState.suggestions || []) : [];
  const grouped = groupSuggestions(raw);
  const myId = socket ? socket.id : null;
  const iVoted = raw.some((s) => s.playerId === myId);

  document.getElementById('suggestion-count').textContent = raw.length;
  document.getElementById('tab-sug-badge').textContent = raw.length;
  document.getElementById('btn-clear-suggestion').classList.toggle('hidden', !iVoted);

  listEl.innerHTML = '';
  if (grouped.length === 0) {
    listEl.innerHTML = '<div class="empty-state">No move suggestions yet. Tap a piece &amp; square to suggest.</div>';
    return;
  }

  const captain = isMyCaptain();
  grouped.forEach((g, idx) => {
    const item = document.createElement('div');
    const votes = g.voters.length;
    const isTop = idx === 0 && votes > 1;
    const iVotedThis = myId && g.voterIds.includes(myId);
    item.className = `suggestion-item${isTop ? ' top-vote' : ''}`;

    let actions = '';
    if (captain) {
      actions = `<button class="btn brass-btn xs" onclick="acceptSuggestion('${g.from}','${g.to}','${g.promotion}')">Play ${escapeHtml(g.san)}</button>`;
    } else if (!iVotedThis) {
      actions = `<button class="btn leather-btn xs" onclick="voteSuggestion('${g.from}','${g.to}','${g.promotion}')">+1 Vote</button>`;
    } else {
      actions = `<span style="color:#4ade80;font-size:11px;font-weight:700;">Voted ✓</span>`;
    }

    item.innerHTML = `
      <div class="sug-left">
        <div class="sug-move-line">
          <span class="suggestion-move">${escapeHtml(g.san)}</span>
          <span style="color:#a88e74;font-size:11px;">${g.from}→${g.to}</span>
          <span class="vote-pill">${votes} ${votes === 1 ? 'vote' : 'votes'}</span>
        </div>
        <div class="sug-voters">By ${g.voters.map(escapeHtml).join(', ')}</div>
      </div>
      <div class="sug-actions">${actions}</div>
    `;
    listEl.appendChild(item);
  });
}

window.acceptSuggestion = (from, to, promotion) => {
  socket.emit('captain_play_move', { from, to, promotion }, (res) => {
    if (res && res.error) showToast(res.error);
  });
  document.querySelector('.tab-btn[data-tab="board"]').click();
};

window.voteSuggestion = (from, to, promotion) => {
  socket.emit('suggest_move', { from, to, promotion });
  showToast('Vote added!');
};

document.getElementById('btn-clear-suggestion').addEventListener('click', () => {
  socket.emit('clear_suggestion');
});

function squareToCoords(sqName) {
  const { col, row } = squareToGridIndex(sqName);
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

function renderGhostArrows() {
  const svg = document.getElementById('arrow-overlay');
  svg.innerHTML = `
    <defs>
      <marker id="arrowhead" markerWidth="6" markerHeight="6" refX="4.2" refY="3" orient="auto">
        <polygon points="0 0, 6 3, 0 6" fill="#f0c36d" />
      </marker>
    </defs>`;
  if (!gameState || gameState.turn !== mySide) return;
  const grouped = groupSuggestions(gameState.suggestions || []);

  grouped.forEach((g) => {
    const start = squareToCoords(g.from);
    const end = squareToCoords(g.to);
    const votes = g.voters.length;
    const strokeW = Math.min(22, 11 + (votes - 1) * 4);

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', start.x);
    line.setAttribute('y1', start.y);
    line.setAttribute('x2', end.x);
    line.setAttribute('y2', end.y);
    line.setAttribute('stroke', votes > 1 ? 'rgba(245, 198, 92, 0.92)' : 'rgba(217, 167, 90, 0.82)');
    line.setAttribute('stroke-width', String(strokeW));
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('marker-end', 'url(#arrowhead)');
    svg.appendChild(line);

    if (votes > 1) {
      const mx = (start.x + end.x) / 2;
      const my = (start.y + end.y) / 2;
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', mx);
      circle.setAttribute('cy', my);
      circle.setAttribute('r', '22');
      circle.setAttribute('fill', '#1c1006');
      circle.setAttribute('stroke', '#f0c36d');
      circle.setAttribute('stroke-width', '4');
      svg.appendChild(circle);

      const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txt.setAttribute('x', mx);
      txt.setAttribute('y', my + 9);
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('fill', '#f5d48a');
      txt.setAttribute('font-size', '26');
      txt.setAttribute('font-weight', '800');
      txt.textContent = String(votes);
      svg.appendChild(txt);
    }
  });
}

// ============================================================
// Chat, Rematch & Game Over Modal
// ============================================================
document.getElementById('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('chat-input');
  if (input.value.trim()) {
    socket.emit('team_chat', { text: input.value });
    input.value = '';
  }
});

document.getElementById('btn-rematch').addEventListener('click', () => socket.emit('rematch'));
document.getElementById('btn-modal-rematch').addEventListener('click', () => {
  document.getElementById('gameover-modal').classList.add('hidden');
  socket.emit('rematch');
});

function showGameOverModal(state, ratingSummary) {
  const modal = document.getElementById('gameover-modal');
  document.getElementById('modal-title').textContent = (state.endReason || 'GAME OVER').toUpperCase();
  document.getElementById('modal-subtitle').textContent = state.winnerSide
    ? `${state.teams[state.winnerSide].name} Wins!`
    : 'Match ended in a Draw.';

  const box = document.getElementById('modal-rating-box');
  if (ratingSummary) {
    const lines = [];
    if (ratingSummary.winTeam) {
      const wt = ratingSummary.winTeam;
      lines.push(`<div><strong>${escapeHtml(wt.name)}</strong>: <span class="delta-pos">+${wt.delta} ELO</span> → ${wt.tier.icon} ${wt.tier.name} (${wt.rating})</div>`);
    }
    if (ratingSummary.loseTeam) {
      const lt = ratingSummary.loseTeam;
      lines.push(`<div><strong>${escapeHtml(lt.name)}</strong>: <span class="delta-neg">${lt.delta} ELO</span> → ${lt.tier.icon} ${lt.tier.name} (${lt.rating})</div>`);
    }
    if (ratingSummary.playerDeltas && ratingSummary.playerDeltas.length > 0) {
      lines.push(`<hr style="border:none;border-top:1px solid #4d3220;margin:8px 0;">`);
      ratingSummary.playerDeltas.forEach((pd) => {
        const cls = pd.delta >= 0 ? 'delta-pos' : 'delta-neg';
        const sign = pd.delta >= 0 ? '+' : '';
        const bonus = pd.isCaptain && pd.delta > 0 ? ' <span style="color:#f5b942;font-size:10.5px;">(+25% Cap Bonus)</span>' : '';
        lines.push(`<div>${escapeHtml(pd.name)}: <span class="${cls}">${sign}${pd.delta}</span> → ${pd.tier.icon} ${pd.rating}${bonus}</div>`);
      });
    }
    box.innerHTML = lines.join('');
  } else {
    box.textContent = 'Draw recorded — no ELO rating change.';
  }
  modal.classList.remove('hidden');
}

document.getElementById('btn-close-modal').addEventListener('click', () => {
  document.getElementById('gameover-modal').classList.add('hidden');
});

// ============================================================
// Persistent Leaderboard Modal (Top Teams & Top Players)
// ============================================================
let leaderboardData = { teams: [], players: [] };
let activeLbTab = 'teams';

async function openLeaderboard() {
  document.getElementById('leaderboard-modal').classList.remove('hidden');
  await refreshLeaderboard();
}

async function refreshLeaderboard() {
  const container = document.getElementById('lb-content');
  container.innerHTML = '<div class="empty-state">Loading rankings…</div>';
  try {
    const res = await fetch(`${currentServerUrl}/api/leaderboard`);
    if (res.ok) {
      leaderboardData = await res.json();
      renderLeaderboard();
      return;
    }
  } catch (e) {}
  if (socket && socket.connected) {
    socket.emit('get_leaderboard', (data) => {
      leaderboardData = data || { teams: [], players: [] };
      renderLeaderboard();
    });
  } else {
    container.innerHTML = '<div class="empty-state">Connect to the server to load rankings.</div>';
  }
}

function renderLeaderboard() {
  const container = document.getElementById('lb-content');
  const rows = leaderboardData[activeLbTab] || [];
  if (rows.length === 0) {
    container.innerHTML = `<div class="empty-state">No ${activeLbTab} ranked yet. Play a match to appear here!</div>`;
    return;
  }
  container.innerHTML = rows.map((entry, idx) => {
    const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
    const tier = entry.tier || { name: 'Silver', icon: '🥈', slug: 'silver' };
    return `
      <div class="lb-row">
        <span class="lb-rank">${medal}</span>
        <span class="lb-name">${escapeHtml(entry.name)}</span>
        <span class="tier-chip tier-${tier.slug}">${tier.icon} ${tier.name} • ${entry.rating}</span>
        <span class="lb-record">${entry.wins}W-${entry.losses}L${entry.draws ? `-${entry.draws}D` : ''}</span>
      </div>`;
  }).join('');
}

document.getElementById('btn-open-leaderboard-lobby').addEventListener('click', openLeaderboard);
document.getElementById('btn-open-leaderboard-game').addEventListener('click', openLeaderboard);
document.getElementById('btn-modal-leaderboard').addEventListener('click', openLeaderboard);
document.getElementById('btn-refresh-leaderboard').addEventListener('click', refreshLeaderboard);
document.getElementById('btn-close-leaderboard').addEventListener('click', () => {
  document.getElementById('leaderboard-modal').classList.add('hidden');
});
document.querySelectorAll('.lb-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.lb-tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    activeLbTab = tab.dataset.lb;
    renderLeaderboard();
  });
});

// ============================================================
// Team-Only WebRTC Voice Chat with AnalyserNode Speaking Glow
// ============================================================
const topMicBtn = document.getElementById('btn-mic-topbar');
const joinVoiceBtn = document.getElementById('btn-voice-join');
const muteVoiceBtn = document.getElementById('btn-voice-mute');
const leaveVoiceBtn = document.getElementById('btn-voice-leave');
const voiceWarning = document.getElementById('voice-warning');
const micMeterWrap = document.getElementById('mic-meter-wrap');
const micMeterFill = document.getElementById('mic-meter-fill');

function updateVoiceUI() {
  if (!isMicJoined) {
    topMicBtn.className = 'btn small voice-btn off';
    topMicBtn.innerHTML = '🎙️ <span class="hide-xs">Voice</span>';
    joinVoiceBtn.classList.remove('hidden');
    muteVoiceBtn.classList.add('hidden');
    leaveVoiceBtn.classList.add('hidden');
    micMeterWrap.classList.add('hidden');
  } else {
    joinVoiceBtn.classList.add('hidden');
    muteVoiceBtn.classList.remove('hidden');
    leaveVoiceBtn.classList.remove('hidden');
    micMeterWrap.classList.remove('hidden');
    if (isMicMuted) {
      topMicBtn.className = 'btn small voice-btn muted';
      topMicBtn.innerHTML = '🔇 <span class="hide-xs">Muted</span>';
      muteVoiceBtn.textContent = 'Unmute';
      micMeterFill.style.width = '0%';
    } else {
      topMicBtn.className = 'btn small voice-btn on';
      topMicBtn.innerHTML = '🎙️ <span class="hide-xs">Live</span>';
      muteVoiceBtn.textContent = 'Mute';
    }
  }
}

function showVoiceWarning(msg) {
  voiceWarning.textContent = msg;
  voiceWarning.classList.remove('hidden');
}

function startMicSpeakingMonitor(stream) {
  stopMicSpeakingMonitor();
  try {
    micAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (micAudioCtx.state === 'suspended') micAudioCtx.resume().catch(() => {});
    const source = micAudioCtx.createMediaStreamSource(stream);
    micAnalyser = micAudioCtx.createAnalyser();
    micAnalyser.fftSize = 256;
    source.connect(micAnalyser);
    const dataArray = new Uint8Array(micAnalyser.frequencyBinCount);

    micMonitorTimer = setInterval(() => {
      if (!isMicJoined || isMicMuted || !micAnalyser) {
        micMeterFill.style.width = '0%';
        if (lastLocalSpeaking) setLocalSpeaking(false);
        return;
      }
      micAnalyser.getByteTimeDomainData(dataArray);
      let sumSq = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const norm = (dataArray[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / dataArray.length);
      const pct = Math.min(100, Math.round(rms * 320));
      micMeterFill.style.width = `${pct}%`;

      const now = Date.now();
      if (rms > 0.045) {
        silenceSince = 0;
        if (!lastLocalSpeaking) setLocalSpeaking(true);
      } else if (lastLocalSpeaking) {
        if (!silenceSince) silenceSince = now;
        if (now - silenceSince > 420) setLocalSpeaking(false);
      }
    }, 90);
  } catch (e) {}
}

function setLocalSpeaking(speaking) {
  lastLocalSpeaking = speaking;
  if (socket) {
    if (speaking) speakingMembers.add(socket.id);
    else speakingMembers.delete(socket.id);
    const row = document.querySelector(`.member-item[data-member-id="${socket.id}"]`);
    if (row) row.classList.toggle('speaking', speaking);
    socket.emit('voice_speaking', { speaking });
  }
}

function stopMicSpeakingMonitor() {
  if (micMonitorTimer) { clearInterval(micMonitorTimer); micMonitorTimer = null; }
  if (micAudioCtx) {
    try { micAudioCtx.close(); } catch (e) {}
    micAudioCtx = null;
  }
  micAnalyser = null;
  lastLocalSpeaking = false;
  silenceSince = 0;
}

async function joinVoice() {
  voiceWarning.classList.add('hidden');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const insecure = window.location.protocol === 'http:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
    showVoiceWarning(
      insecure
        ? '⚠️ Microphone is blocked on plain HTTP. Open this app over HTTPS or http://localhost:3000 (or grant mic permission in the Android app).'
        : '⚠️ Microphone API is not available in this browser.'
    );
    return;
  }
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false
    });
    isMicJoined = true;
    isMicMuted = false;
    updateVoiceUI();
    startMicSpeakingMonitor(localStream);

    socket.emit('voice_join', async (res) => {
      if (res && res.peers) {
        for (const peer of res.peers) {
          peerNames[peer.id] = peer.name;
          await createPeerConnection(peer.id, true);
        }
      }
    });
    showToast('Joined private team voice chat!');
  } catch (err) {
    const insecure = window.location.protocol === 'http:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
    showVoiceWarning(
      insecure
        ? '⚠️ Mic blocked on HTTP. Use HTTPS or localhost to enable live team voice.'
        : '⚠️ Microphone permission denied. Allow microphone access in browser or app settings.'
    );
  }
}

function toggleMute() {
  if (!isMicJoined || !localStream) return;
  isMicMuted = !isMicMuted;
  localStream.getAudioTracks().forEach((track) => { track.enabled = !isMicMuted; });
  if (isMicMuted) setLocalSpeaking(false);
  socket.emit('voice_mute_status', { muted: isMicMuted });
  updateVoiceUI();
}

function cleanupPeer(peerId) {
  if (peers[peerId]) {
    try { peers[peerId].close(); } catch (e) {}
    delete peers[peerId];
  }
  delete peerStates[peerId];
  delete peerNames[peerId];
  delete pendingCandidates[peerId];
  delete makingOffer[peerId];
  const audioEl = document.getElementById(`audio-${peerId}`);
  if (audioEl) audioEl.remove();
  updatePeerCount();
}

function closeAllPeerConnections() {
  Object.keys(peers).forEach((id) => cleanupPeer(id));
  document.getElementById('audio-container').innerHTML = '';
  document.getElementById('btn-enable-audio').classList.add('hidden');
  updatePeerCount();
}

async function flushPendingCandidates(peerId, pc) {
  const queue = pendingCandidates[peerId];
  if (!queue || queue.length === 0) return;
  pendingCandidates[peerId] = [];
  for (const cand of queue) {
    try { await pc.addIceCandidate(cand); } catch (e) {}
  }
}

document.getElementById('btn-enable-audio').addEventListener('click', () => {
  const audios = document.querySelectorAll('#audio-container audio');
  audios.forEach((a) => a.play().catch(() => {}));
  document.getElementById('btn-enable-audio').classList.add('hidden');
  showToast('Teammate audio enabled!');
});

function leaveVoice() {
  if (!isMicJoined && !localStream) return;
  setLocalSpeaking(false);
  stopMicSpeakingMonitor();
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  isMicJoined = false;
  isMicMuted = false;
  closeAllPeerConnections();
  if (socket && socket.connected) socket.emit('voice_leave');
  updateVoiceUI();
}

topMicBtn.addEventListener('click', () => {
  if (!isMicJoined) joinVoice();
  else toggleMute();
});
joinVoiceBtn.addEventListener('click', joinVoice);
muteVoiceBtn.addEventListener('click', toggleMute);
leaveVoiceBtn.addEventListener('click', () => {
  leaveVoice();
  showToast('Left team voice chat.');
});

async function createPeerConnection(peerId, isInitiator) {
  if (peers[peerId]) return peers[peerId];
  const pc = new RTCPeerConnection(rtcConfig);
  peers[peerId] = pc;
  peerStates[peerId] = 'connecting';
  if (!pendingCandidates[peerId]) pendingCandidates[peerId] = [];

  if (localStream) {
    localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  }

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('webrtc_signal', { targetId: peerId, signal: { candidate: event.candidate } });
    }
  };

  pc.ontrack = (event) => {
    let audioEl = document.getElementById(`audio-${peerId}`);
    if (!audioEl) {
      audioEl = document.createElement('audio');
      audioEl.id = `audio-${peerId}`;
      audioEl.autoplay = true;
      audioEl.playsInline = true;
      audioEl.muted = false;
      audioEl.volume = 1.0;
      document.getElementById('audio-container').appendChild(audioEl);
    }
    const stream = (event.streams && event.streams[0]) ? event.streams[0] : new MediaStream([event.track]);
    audioEl.srcObject = stream;
    audioEl.play().catch(() => {
      document.getElementById('btn-enable-audio').classList.remove('hidden');
      showVoiceWarning('Browser paused teammate audio. Tap "Enable Teammate Audio" below to hear your squad.');
    });
    updatePeerCount();
  };

  const handleState = () => {
    const state = pc.connectionState || pc.iceConnectionState;
    if (state === 'connected' || state === 'completed') {
      peerStates[peerId] = 'connected';
      voiceWarning.classList.add('hidden');
    } else if (state === 'failed') {
      peerStates[peerId] = 'failed';
      showVoiceWarning('Voice connection failed with a teammate (firewall/NAT). Try same Wi-Fi or HTTPS, or rejoin voice.');
    } else if (state === 'closed') {
      cleanupPeer(peerId);
      return;
    } else {
      peerStates[peerId] = 'connecting';
    }
    updatePeerCount();
  };
  pc.onconnectionstatechange = handleState;
  pc.oniceconnectionstatechange = handleState;

  if (isInitiator) {
    try {
      makingOffer[peerId] = true;
      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);
      socket.emit('webrtc_signal', { targetId: peerId, signal: { sdp: pc.localDescription } });
    } catch (err) {
      console.warn('Create offer failed:', err);
    } finally {
      makingOffer[peerId] = false;
    }
  }

  updatePeerCount();
  return pc;
}

function updatePeerCount() {
  const peerIds = Object.keys(peers);
  const count = peerIds.length + (isMicJoined ? 1 : 0);
  document.getElementById('voice-peer-count').textContent = `${count} in voice`;

  const listEl = document.getElementById('voice-peer-list');
  if (!listEl) return;
  if (peerIds.length === 0) {
    listEl.innerHTML = isMicJoined
      ? '<div class="voice-peer-row"><span>Your mic is active — waiting for teammates to join voice…</span></div>'
      : '';
    return;
  }
  listEl.innerHTML = peerIds.map((id) => {
    const st = peerStates[id] || 'connecting';
    const label = st === 'connected' ? '● Connected' : st === 'failed' ? '● Failed' : '● Connecting…';
    const name = peerNames[id] || 'Teammate';
    return `<div class="voice-peer-row"><span>${escapeHtml(name)}</span><span class="voice-state-dot ${st}">${label}</span></div>`;
  }).join('');
}

// Start connection!
document.getElementById('btn-open-rules-lobby').addEventListener('click', () => {
  document.getElementById('rules-modal').classList.remove('hidden');
});
document.getElementById('btn-open-rules-game').addEventListener('click', () => {
  document.getElementById('rules-modal').classList.remove('hidden');
});
document.getElementById('btn-close-rules').addEventListener('click', () => {
  document.getElementById('rules-modal').classList.add('hidden');
});

connectToGameServer(currentServerUrl);
