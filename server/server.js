const express = require('express');
const http = require('http');
const fs = require('fs');
const { Server } = require('socket.io');
const { Chess } = require('chess.js');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(express.static(path.join(__dirname, '../mobile-app/www')));

// Allow Capacitor / cross-origin clients to read leaderboard & health endpoints
app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ============================================================
// Persistent ELO & Rank Tier Storage (server/data/ratings.json)
// ============================================================
const DATA_DIR = path.join(__dirname, 'data');
const RATINGS_FILE = path.join(DATA_DIR, 'ratings.json');

const BOT_RATINGS = {
  easy: 1050,
  medium: 1350,
  hard: 1650
};

const BOT_LABELS = {
  easy: 'Easy',
  medium: 'Moderate',
  hard: 'Difficult'
};

function getRankTier(rating) {
  if (rating >= 1800) return { name: 'Grandmaster', icon: '👑', slug: 'grandmaster' };
  if (rating >= 1600) return { name: 'Diamond', icon: '💠', slug: 'diamond' };
  if (rating >= 1400) return { name: 'Platinum', icon: '💎', slug: 'platinum' };
  if (rating >= 1250) return { name: 'Gold', icon: '🥇', slug: 'gold' };
  if (rating >= 1100) return { name: 'Silver', icon: '🥈', slug: 'silver' };
  return { name: 'Bronze', icon: '🥉', slug: 'bronze' };
}

const playerRatings = new Map();
const teamRatings = new Map();

function loadRatings() {
  try {
    if (!fs.existsSync(RATINGS_FILE)) return;
    const raw = fs.readFileSync(RATINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.players && typeof parsed.players === 'object') {
      Object.entries(parsed.players).forEach(([k, v]) => {
        if (v && typeof v.rating === 'number') {
          playerRatings.set(k, {
            displayName: v.displayName || k,
            rating: v.rating,
            wins: v.wins || 0,
            losses: v.losses || 0,
            draws: v.draws || 0
          });
        }
      });
    }
    if (parsed.teams && typeof parsed.teams === 'object') {
      Object.entries(parsed.teams).forEach(([k, v]) => {
        if (v && typeof v.rating === 'number') {
          teamRatings.set(k, {
            displayName: v.displayName || k,
            rating: v.rating,
            wins: v.wins || 0,
            losses: v.losses || 0,
            draws: v.draws || 0
          });
        }
      });
    }
  } catch (err) {
    console.error('Warning: could not load ratings.json:', err.message);
  }
}

function saveRatings() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const payload = {
      updatedAt: new Date().toISOString(),
      players: Object.fromEntries(playerRatings.entries()),
      teams: Object.fromEntries(teamRatings.entries())
    };
    const tmpFile = `${RATINGS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpFile, RATINGS_FILE);
  } catch (err) {
    console.error('Warning: could not save ratings.json:', err.message);
  }
}

loadRatings();

function getOrCreatePlayer(name) {
  const clean = (name || 'Player').trim();
  const key = clean.toLowerCase();
  if (!playerRatings.has(key)) {
    playerRatings.set(key, { displayName: clean, rating: 1200, wins: 0, losses: 0, draws: 0 });
    saveRatings();
  }
  return playerRatings.get(key);
}

function getOrCreateTeam(teamName, isBotKey = false) {
  const clean = (teamName || 'Squad').trim();
  const key = clean.toLowerCase();
  if (!teamRatings.has(key)) {
    const startRating = isBotKey ? (BOT_RATINGS[key.replace('bot_', '')] || 1350) : 1200;
    teamRatings.set(key, { displayName: clean, rating: startRating, wins: 0, losses: 0, draws: 0 });
    if (!isBotKey) saveRatings();
  }
  return teamRatings.get(key);
}

function buildLeaderboard() {
  const serializeEntry = (entry) => ({
    name: entry.displayName,
    rating: entry.rating,
    wins: entry.wins || 0,
    losses: entry.losses || 0,
    draws: entry.draws || 0,
    tier: getRankTier(entry.rating)
  });

  const teams = Array.from(teamRatings.entries())
    .filter(([k]) => !k.startsWith('bot_'))
    .map(([, v]) => serializeEntry(v))
    .sort((a, b) => b.rating - a.rating || b.wins - a.wins)
    .slice(0, 50);

  const players = Array.from(playerRatings.values())
    .map(serializeEntry)
    .sort((a, b) => b.rating - a.rating || b.wins - a.wins)
    .slice(0, 50);

  return { teams, players, updatedAt: new Date().toISOString() };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, rooms: rooms.size, playersTracked: playerRatings.size, teamsTracked: teamRatings.size });
});

app.get('/api/leaderboard', (req, res) => {
  res.json(buildLeaderboard());
});

// ============================================================
// Room Management & Chess AI Engine
// ============================================================
const rooms = new Map();

function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return rooms.has(id) ? generateRoomId() : id;
}

function getTeamCapacity(teamSize) {
  if (teamSize === '2v2') return 2;
  if (teamSize === '3v3') return 3;
  return Infinity;
}

const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
const PST = {
  p: [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [ 5,  5, 10, 25, 25, 10,  5,  5],
    [ 0,  0,  0, 20, 20,  0,  0,  0],
    [ 5, -5,-10,  0,  0,-10, -5,  5],
    [ 5, 10, 10,-20,-20, 10, 10,  5],
    [ 0,  0,  0,  0,  0,  0,  0,  0]
  ],
  n: [
    [-50,-40,-30,-30,-30,-30,-40,-50],
    [-40,-20,  0,  0,  0,  0,-20,-40],
    [-30,  0, 10, 15, 15, 10,  0,-30],
    [-30,  5, 15, 20, 20, 15,  5,-30],
    [-30,  0, 15, 20, 20, 15,  0,-30],
    [-30,  5, 10, 15, 15, 10,  5,-30],
    [-40,-20,  0,  5,  5,  0,-20,-40],
    [-50,-40,-30,-30,-30,-30,-40,-50]
  ],
  b: [
    [-20,-10,-10,-10,-10,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5, 10, 10,  5,  0,-10],
    [-10,  5,  5, 10, 10,  5,  5,-10],
    [-10,  0, 10, 10, 10, 10,  0,-10],
    [-10, 10, 10, 10, 10, 10, 10,-10],
    [-10,  5,  0,  0,  0,  0,  5,-10],
    [-20,-10,-10,-10,-10,-10,-10,-20]
  ],
  r: [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [ 5, 10, 10, 10, 10, 10, 10,  5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [ 0,  0,  0,  5,  5,  0,  0,  0]
  ],
  q: [
    [-20,-10,-10, -5, -5,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5,  5,  5,  5,  0,-10],
    [ -5,  0,  5,  5,  5,  5,  0, -5],
    [  0,  0,  5,  5,  5,  5,  0, -5],
    [-10,  5,  5,  5,  5,  5,  0,-10],
    [-10,  0,  5,  0,  0,  0,  0,-10],
    [-20,-10,-10, -5, -5,-10,-10,-20]
  ],
  k: [
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-20,-30,-30,-40,-40,-30,-30,-20],
    [-10,-20,-20,-20,-20,-20,-20,-10],
    [ 20, 20,  0,  0,  0,  0, 20, 20],
    [ 20, 30, 10,  0,  0, 10, 30, 20]
  ]
};

function evaluateBoard(chess) {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? -99999 : 99999;
  if (chess.isDraw()) return 0;
  let total = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const val = PIECE_VALUES[piece.type] || 0;
      const table = PST[piece.type];
      const posBonus = table ? (piece.color === 'w' ? table[r][c] : table[7 - r][c]) : 0;
      total += piece.color === 'w' ? (val + posBonus) : -(val + posBonus);
    }
  }
  return total;
}

function minimax(chess, depth, alpha, beta, isMaximizing) {
  if (depth === 0 || chess.isGameOver()) return evaluateBoard(chess);
  const moves = chess.moves({ verbose: true });
  moves.sort((a, b) => (b.captured ? 10 : 0) - (a.captured ? 10 : 0));
  if (isMaximizing) {
    let maxEval = -Infinity;
    for (const m of moves) {
      chess.move(m);
      const ev = minimax(chess, depth - 1, alpha, beta, false);
      chess.undo();
      if (ev > maxEval) maxEval = ev;
      if (ev > alpha) alpha = ev;
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const m of moves) {
      chess.move(m);
      const ev = minimax(chess, depth - 1, alpha, beta, true);
      chess.undo();
      if (ev < minEval) minEval = ev;
      if (ev < beta) beta = ev;
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

function pickBestBotMove(fen, difficulty = 'medium') {
  const chess = new Chess(fen);
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;
  if (difficulty === 'easy') {
    const captures = moves.filter((m) => m.captured);
    if (captures.length > 0 && Math.random() < 0.45) {
      return captures[Math.floor(Math.random() * captures.length)];
    }
    return moves[Math.floor(Math.random() * moves.length)];
  }
  const depth = difficulty === 'hard' ? 3 : 2;
  const isWhite = chess.turn() === 'w';
  let bestMove = moves[0];
  let bestScore = isWhite ? -Infinity : Infinity;
  moves.sort(() => Math.random() - 0.5);
  moves.sort((a, b) => (b.captured ? 10 : 0) - (a.captured ? 10 : 0));
  for (const m of moves) {
    chess.move(m);
    const score = minimax(chess, depth - 1, -Infinity, Infinity, !isWhite);
    chess.undo();
    if (isWhite ? score > bestScore : score < bestScore) {
      bestScore = score;
      bestMove = m;
    }
  }
  return bestMove;
}

function buildPublicRoomState(room) {
  const serializeTeam = (side) => {
    const team = room.teams[side];
    const hasHumans = team.members.length > 0;
    const isBotActive = !hasHumans && room.aiEnabled;
    const isWaiting = !hasHumans && !room.aiEnabled;
    const botRating = BOT_RATINGS[room.botDifficulty] || 1350;
    const botLabel = BOT_LABELS[room.botDifficulty] || 'Moderate';

    if (isBotActive) {
      return {
        name: `Grandmaster Automaton (${botLabel} AI)`,
        isBot: true,
        isWaiting: false,
        botDifficulty: room.botDifficulty,
        rating: botRating,
        tier: getRankTier(botRating),
        wins: 0,
        losses: 0,
        draws: 0,
        captainId: 'BOT_CAPTAIN',
        members: [{
          id: 'BOT_CAPTAIN',
          name: `Clockwork Master (${botLabel})`,
          isCaptain: true,
          isBot: true,
          rating: botRating,
          tier: getRankTier(botRating),
          wins: 0,
          losses: 0,
          muted: true,
          inVoice: false,
          speaking: false
        }]
      };
    }

    if (isWaiting) {
      return {
        name: side === 'b' ? 'Waiting for Challenger...' : 'Waiting for White Squad...',
        isBot: false,
        isWaiting: true,
        botDifficulty: room.botDifficulty,
        rating: null,
        tier: null,
        wins: 0,
        losses: 0,
        draws: 0,
        captainId: null,
        members: []
      };
    }

    const teamStats = getOrCreateTeam(team.name);
    return {
      name: team.name,
      isBot: false,
      isWaiting: false,
      botDifficulty: room.botDifficulty,
      rating: teamStats.rating,
      tier: getRankTier(teamStats.rating),
      wins: teamStats.wins,
      losses: teamStats.losses,
      draws: teamStats.draws || 0,
      captainId: team.captainId,
      members: team.members.map((m) => {
        const pStats = getOrCreatePlayer(m.name);
        return {
          id: m.id,
          name: m.name,
          isCaptain: m.id === team.captainId,
          isBot: false,
          rating: pStats.rating,
          tier: getRankTier(pStats.rating),
          wins: pStats.wins,
          losses: pStats.losses,
          muted: !!m.muted,
          inVoice: !!m.inVoice,
          speaking: !!m.speaking
        };
      })
    };
  };

  const history = room.chess.history({ verbose: true });
  const lastMove = history.length > 0 ? history[history.length - 1] : null;

  return {
    roomId: room.roomId,
    mode: room.mode,
    teamSize: room.teamSize,
    teamCapacity: Number.isFinite(getTeamCapacity(room.teamSize)) ? getTeamCapacity(room.teamSize) : null,
    status: room.chess.isGameOver() ? 'over' : room.status,
    aiEnabled: room.aiEnabled,
    fen: room.chess.fen(),
    pgn: room.chess.pgn(),
    turn: room.chess.turn(),
    history,
    lastMove,
    inCheck: room.chess.inCheck(),
    isGameOver: room.chess.isGameOver(),
    winnerSide: room.winnerSide,
    endReason: room.endReason,
    botDifficulty: room.botDifficulty,
    teams: { w: serializeTeam('w'), b: serializeTeam('b') },
    suggestions: room.suggestions[room.chess.turn()] || []
  };
}

// Emit room state without leaking opposing team suggestions
function emitStateToRoom(room, eventName = 'room_updated', extraPayload = null) {
  const base = buildPublicRoomState(room);
  const currentTurn = room.chess.turn();
  ['w', 'b'].forEach((side) => {
    const teamState = {
      ...base,
      suggestions: side === currentTurn ? (room.suggestions[side] || []) : []
    };
    room.teams[side].members.forEach((m) => {
      if (eventName === 'room_updated') {
        io.to(m.id).emit('room_updated', teamState);
      } else {
        io.to(m.id).emit(eventName, { ...extraPayload, state: teamState });
      }
    });
  });
}

function applyMatchRatings(room, winnerSide) {
  if (room.ratingsApplied) return null;
  room.ratingsApplied = true;

  // Draw: record draw counts without changing ELO
  if (!winnerSide) {
    ['w', 'b'].forEach((side) => {
      if (room.teams[side].members.length === 0) return;
      const t = getOrCreateTeam(room.teams[side].name);
      t.draws = (t.draws || 0) + 1;
      room.teams[side].members.forEach((m) => {
        const p = getOrCreatePlayer(m.name);
        p.draws = (p.draws || 0) + 1;
      });
    });
    saveRatings();
    return null;
  }

  const loserSide = winnerSide === 'w' ? 'b' : 'w';
  const winIsBot = room.teams[winnerSide].members.length === 0;
  const loseIsBot = room.teams[loserSide].members.length === 0;

  const winRatingRef = winIsBot ? (BOT_RATINGS[room.botDifficulty] || 1350) : getOrCreateTeam(room.teams[winnerSide].name).rating;
  const loseRatingRef = loseIsBot ? (BOT_RATINGS[room.botDifficulty] || 1350) : getOrCreateTeam(room.teams[loserSide].name).rating;

  const expectedWin = 1 / (1 + Math.pow(10, (loseRatingRef - winRatingRef) / 400));
  const delta = Math.max(10, Math.round(32 * (1 - expectedWin)));
  const captainBonusDelta = Math.round(delta * 1.25);

  let winTeamSummary = null;
  let loseTeamSummary = null;
  const playerDeltas = [];

  if (!winIsBot) {
    const winTeamStats = getOrCreateTeam(room.teams[winnerSide].name);
    winTeamStats.rating += delta;
    winTeamStats.wins += 1;
    winTeamSummary = {
      name: winTeamStats.displayName,
      rating: winTeamStats.rating,
      delta,
      tier: getRankTier(winTeamStats.rating)
    };
    room.teams[winnerSide].members.forEach((m) => {
      const p = getOrCreatePlayer(m.name);
      const isCap = m.id === room.teams[winnerSide].captainId;
      const gain = isCap ? captainBonusDelta : delta;
      p.rating += gain;
      p.wins += 1;
      playerDeltas.push({
        name: p.displayName,
        side: winnerSide,
        isCaptain: isCap,
        delta: gain,
        rating: p.rating,
        tier: getRankTier(p.rating)
      });
    });
  }

  if (!loseIsBot) {
    const loseTeamStats = getOrCreateTeam(room.teams[loserSide].name);
    loseTeamStats.rating = Math.max(100, loseTeamStats.rating - delta);
    loseTeamStats.losses += 1;
    loseTeamSummary = {
      name: loseTeamStats.displayName,
      rating: loseTeamStats.rating,
      delta: -delta,
      tier: getRankTier(loseTeamStats.rating)
    };
    room.teams[loserSide].members.forEach((m) => {
      const p = getOrCreatePlayer(m.name);
      const before = p.rating;
      p.rating = Math.max(100, p.rating - delta);
      p.losses += 1;
      playerDeltas.push({
        name: p.displayName,
        side: loserSide,
        isCaptain: m.id === room.teams[loserSide].captainId,
        delta: p.rating - before,
        rating: p.rating,
        tier: getRankTier(p.rating)
      });
    });
  }

  saveRatings();

  return {
    delta,
    captainBonusDelta,
    winIsBot,
    loseIsBot,
    winTeam: winTeamSummary,
    loseTeam: loseTeamSummary,
    playerDeltas
  };
}

function triggerBotIfNeeded(roomId) {
  const room = rooms.get(roomId);
  if (!room || room.chess.isGameOver()) return;
  if (!room.aiEnabled || room.status !== 'active') return;
  const currentTurn = room.chess.turn();
  if (room.teams[currentTurn].members.length > 0) return;

  if (room.botTimer) clearTimeout(room.botTimer);
  room.botTimer = setTimeout(() => {
    const freshRoom = rooms.get(roomId);
    if (!freshRoom || freshRoom.chess.isGameOver()) return;
    if (!freshRoom.aiEnabled || freshRoom.status !== 'active') return;
    if (freshRoom.chess.turn() !== currentTurn) return;
    if (freshRoom.teams[currentTurn].members.length > 0) return;

    const bestMove = pickBestBotMove(freshRoom.chess.fen(), freshRoom.botDifficulty);
    if (!bestMove) return;
    const executed = freshRoom.chess.move(bestMove);
    if (!executed) return;

    freshRoom.suggestions.w = [];
    freshRoom.suggestions.b = [];

    let ratingSummary = null;
    if (freshRoom.chess.isGameOver()) {
      if (freshRoom.chess.isCheckmate()) {
        freshRoom.winnerSide = currentTurn;
        freshRoom.endReason = 'Checkmate';
        ratingSummary = applyMatchRatings(freshRoom, currentTurn);
      } else {
        freshRoom.winnerSide = null;
        freshRoom.endReason = freshRoom.chess.isStalemate() ? 'Stalemate' : 'Draw';
        applyMatchRatings(freshRoom, null);
      }
    }

    emitStateToRoom(freshRoom, 'move_executed', {
      move: executed,
      byBot: true,
      ratingSummary
    });
  }, 750);
}

function removeSocketFromRoom(socket) {
  const { roomId, side } = socket.data || {};
  if (!roomId || !side) return;
  const room = rooms.get(roomId);
  if (!room) {
    socket.data = {};
    return;
  }

  const team = room.teams[side];
  const wasMember = team.members.some((m) => m.id === socket.id);
  if (!wasMember) {
    socket.leave(roomId);
    socket.data = {};
    return;
  }

  team.members = team.members.filter((m) => m.id !== socket.id);
  team.members.forEach((m) => {
    io.to(m.id).emit('voice_peer_left', { peerId: socket.id });
  });

  if (team.captainId === socket.id) {
    team.captainId = team.members.length > 0 ? team.members[0].id : null;
  }

  // Remove departed player's move suggestions
  room.suggestions[side] = room.suggestions[side].filter((s) => s.playerId !== socket.id);

  socket.leave(roomId);
  socket.data = {};

  if (room.teams.w.members.length === 0 && room.teams.b.members.length === 0) {
    if (room.botTimer) clearTimeout(room.botTimer);
    rooms.delete(roomId);
    return;
  }

  // In Team Mode, if a side becomes empty, pause in waiting state instead of silently forcing AI
  if (room.mode === 'team' && team.members.length === 0 && !room.aiEnabled) {
    room.status = 'waiting';
  }

  emitStateToRoom(room, 'room_updated');
  triggerBotIfNeeded(roomId);
}

function isTeamTurnReady(room, side) {
  return room.status === 'active' && !room.chess.isGameOver() && room.chess.turn() === side;
}

io.on('connection', (socket) => {
  socket.on('get_leaderboard', (callback) => {
    if (typeof callback === 'function') callback(buildLeaderboard());
  });

  socket.on('create_room', ({ playerName, teamName, mode, teamSize, botDifficulty }, callback) => {
    const cleanName = (playerName || '').trim();
    const cleanTeam = (teamName || '').trim() || (mode === 'ai' ? `${cleanName || 'Player'}'s Club` : 'Royal Knights');
    if (!cleanName) return callback({ error: 'Please enter your Player Callsign first.' });

    const validMode = mode === 'ai' ? 'ai' : 'team';
    const validTeamSize = ['2v2', '3v3', 'open'].includes(teamSize) ? teamSize : 'open';
    const validDiff = ['easy', 'medium', 'hard'].includes(botDifficulty) ? botDifficulty : 'medium';

    const roomId = generateRoomId();
    getOrCreatePlayer(cleanName);
    getOrCreateTeam(cleanTeam);

    const room = {
      roomId,
      mode: validMode,
      teamSize: validMode === 'ai' ? 'open' : validTeamSize,
      status: validMode === 'ai' ? 'active' : 'waiting',
      aiEnabled: validMode === 'ai',
      chess: new Chess(),
      botDifficulty: validDiff,
      botTimer: null,
      teams: {
        w: {
          name: cleanTeam,
          captainId: socket.id,
          members: [{ id: socket.id, name: cleanName, muted: false, inVoice: false, speaking: false }]
        },
        b: {
          name: 'Challenger Club',
          captainId: null,
          members: []
        }
      },
      suggestions: { w: [], b: [] },
      winnerSide: null,
      endReason: null,
      ratingsApplied: false
    };

    rooms.set(roomId, room);
    socket.join(roomId);
    socket.data = { roomId, side: 'w', playerName: cleanName };
    callback({ ok: true, roomId, side: 'w', state: buildPublicRoomState(room) });
  });

  socket.on('join_room', ({ roomId, playerName, teamName, preferredSide }, callback) => {
    const cleanId = (roomId || '').trim().toUpperCase();
    const cleanName = (playerName || '').trim();
    const room = rooms.get(cleanId);
    if (!room) return callback({ error: 'Table not found. Check your 6-digit Table ID.' });
    if (!cleanName) return callback({ error: 'Please enter your Player Callsign first.' });

    const cap = getTeamCapacity(room.teamSize);
    let side = preferredSide;
    if (side !== 'w' && side !== 'b') {
      if (room.teams.b.members.length === 0) side = 'b';
      else if (room.teams.b.members.length < cap && room.teams.b.members.length <= room.teams.w.members.length) side = 'b';
      else if (room.teams.w.members.length < cap) side = 'w';
      else side = 'b';
    }

    if (room.teams[side].members.length >= cap) {
      const other = side === 'w' ? 'b' : 'w';
      const label = side === 'w' ? 'White' : 'Black';
      const otherLabel = other === 'w' ? 'White' : 'Black';
      return callback({ error: `${label} squad is full (${cap}/${cap} for ${room.teamSize}). Try joining ${otherLabel}!` });
    }

    getOrCreatePlayer(cleanName);
    const team = room.teams[side];
    if (team.members.length === 0 && teamName && teamName.trim()) {
      team.name = teamName.trim();
      getOrCreateTeam(team.name);
    }

    team.members.push({ id: socket.id, name: cleanName, muted: false, inVoice: false, speaking: false });
    if (!team.captainId) team.captainId = socket.id;

    // Real opponent joined -> stop waiting & turn off AI takeover
    if (room.teams.w.members.length > 0 && room.teams.b.members.length > 0) {
      if (room.botTimer) clearTimeout(room.botTimer);
      room.aiEnabled = false;
      room.status = 'active';
    }

    socket.join(cleanId);
    socket.data = { roomId: cleanId, side, playerName: cleanName };

    emitStateToRoom(room, 'room_updated');
    const teammates = team.members.filter((m) => m.id !== socket.id).map((m) => ({ id: m.id, name: m.name, inVoice: !!m.inVoice }));
    callback({
      ok: true,
      roomId: cleanId,
      side,
      teammates,
      state: {
        ...buildPublicRoomState(room),
        suggestions: room.chess.turn() === side ? (room.suggestions[side] || []) : []
      }
    });
  });

  socket.on('switch_side', ({ targetSide }, callback) => {
    const { roomId, side, playerName } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || !side) return callback?.({ error: 'Not in a room.' });
    if (targetSide !== 'w' && targetSide !== 'b') return callback?.({ error: 'Invalid side.' });
    if (targetSide === side) return callback?.({ ok: true, side });
    if (room.chess.history().length > 0 && room.status !== 'waiting') {
      return callback?.({ error: 'Cannot switch teams after moves have started.' });
    }

    const cap = getTeamCapacity(room.teamSize);
    if (room.teams[targetSide].members.length >= cap) {
      return callback?.({ error: `That squad is already full (${cap}/${cap}).` });
    }

    const oldTeam = room.teams[side];
    const movingMember = oldTeam.members.find((m) => m.id === socket.id);
    if (!movingMember) return callback?.({ error: 'Member not found.' });

    // Cleanly isolate voice: leave old team voice peers
    oldTeam.members = oldTeam.members.filter((m) => m.id !== socket.id);
    oldTeam.members.forEach((m) => io.to(m.id).emit('voice_peer_left', { peerId: socket.id }));
    if (oldTeam.captainId === socket.id) {
      oldTeam.captainId = oldTeam.members.length > 0 ? oldTeam.members[0].id : null;
    }

    movingMember.speaking = false;
    const newTeam = room.teams[targetSide];
    newTeam.members.push(movingMember);
    if (!newTeam.captainId) newTeam.captainId = socket.id;
    socket.data.side = targetSide;

    // Notify existing voice-connected teammates strictly on the new team (newcomer initiates offers to avoid glare)
    const newVoicePeers = newTeam.members
      .filter((m) => m.id !== socket.id && m.inVoice)
      .map((m) => ({ id: m.id, name: m.name }));
    if (movingMember.inVoice) {
      newVoicePeers.forEach((peer) => {
        io.to(peer.id).emit('voice_peer_joined', { peerId: socket.id, peerName: playerName });
      });
    }

    if (room.teams.w.members.length > 0 && room.teams.b.members.length > 0) {
      if (room.botTimer) clearTimeout(room.botTimer);
      room.aiEnabled = false;
      room.status = 'active';
    } else if (!room.aiEnabled) {
      room.status = 'waiting';
    }

    emitStateToRoom(room, 'room_updated');
    callback?.({ ok: true, side: targetSide, peers: movingMember.inVoice ? newVoicePeers : [] });
  });

  socket.on('start_vs_ai', ({ difficulty }, callback) => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return callback?.({ error: 'Room not found.' });
    const oppSide = side === 'w' ? 'b' : 'w';
    if (room.teams[oppSide].members.length > 0) {
      return callback?.({ error: 'Human opponents are already seated on that team!' });
    }
    if (room.teams[side].captainId !== socket.id) {
      return callback?.({ error: 'Only the Team Captain can start the match vs AI.' });
    }
    if (['easy', 'medium', 'hard'].includes(difficulty)) {
      room.botDifficulty = difficulty;
    }
    room.aiEnabled = true;
    room.status = 'active';
    emitStateToRoom(room, 'room_updated');
    triggerBotIfNeeded(roomId);
    callback?.({ ok: true });
  });

  socket.on('set_bot_difficulty', ({ difficulty }) => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    if (room.teams[side].captainId !== socket.id && room.teams.w.captainId !== socket.id) return;
    if (['easy', 'medium', 'hard'].includes(difficulty)) {
      room.botDifficulty = difficulty;
      emitStateToRoom(room, 'room_updated');
    }
  });

  socket.on('suggest_move', ({ from, to, promotion }) => {
    const { roomId, side, playerName } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || !isTeamTurnReady(room, side)) return;

    const testChess = new Chess(room.chess.fen());
    try {
      const moveObj = testChess.move({ from, to, promotion: promotion || 'q' });
      if (!moveObj) return;

      const filtered = room.suggestions[side].filter((s) => s.playerId !== socket.id);
      filtered.push({
        playerId: socket.id,
        playerName,
        from: moveObj.from,
        to: moveObj.to,
        san: moveObj.san,
        promotion: moveObj.promotion || promotion || 'q',
        timestamp: Date.now()
      });
      room.suggestions[side] = filtered;

      room.teams[side].members.forEach((m) => {
        io.to(m.id).emit('team_suggestions_updated', { suggestions: room.suggestions[side] });
      });
    } catch (e) {}
  });

  socket.on('clear_suggestion', () => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || !side) return;
    room.suggestions[side] = room.suggestions[side].filter((s) => s.playerId !== socket.id);
    room.teams[side].members.forEach((m) => {
      io.to(m.id).emit('team_suggestions_updated', { suggestions: room.suggestions[side] });
    });
  });

  socket.on('captain_play_move', ({ from, to, promotion }, callback) => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || room.chess.isGameOver()) return;

    if (room.status === 'waiting') {
      if (callback) callback({ error: 'Waiting for opponent squad! Share your Table ID or click "Start vs AI Instead".' });
      return;
    }

    const team = room.teams[side];
    if (team.captainId !== socket.id) {
      if (callback) callback({ error: 'Only the Team Captain can execute the official move!' });
      return;
    }
    if (room.chess.turn() !== side) {
      if (callback) callback({ error: 'Wait for your team turn!' });
      return;
    }

    try {
      const move = room.chess.move({ from, to, promotion: promotion || 'q' });
      if (!move) {
        if (callback) callback({ error: 'Illegal chess move.' });
        return;
      }

      room.suggestions.w = [];
      room.suggestions.b = [];

      let ratingSummary = null;
      if (room.chess.isGameOver()) {
        if (room.chess.isCheckmate()) {
          room.winnerSide = side;
          room.endReason = 'Checkmate';
          ratingSummary = applyMatchRatings(room, side);
        } else {
          room.winnerSide = null;
          room.endReason = room.chess.isStalemate() ? 'Stalemate' : 'Draw';
          applyMatchRatings(room, null);
        }
      }

      emitStateToRoom(room, 'move_executed', {
        move,
        byBot: false,
        ratingSummary
      });

      if (callback) callback({ ok: true });
      triggerBotIfNeeded(roomId);
    } catch (err) {
      if (callback) callback({ error: 'Invalid move.' });
    }
  });

  socket.on('transfer_captain', ({ targetMemberId }, callback) => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const team = room.teams[side];
    if (team.captainId !== socket.id) {
      return callback?.({ error: 'Only the current Captain can pass the crown.' });
    }
    const target = team.members.find((m) => m.id === targetMemberId);
    if (!target) return callback?.({ error: 'Teammate not found.' });
    team.captainId = targetMemberId;
    emitStateToRoom(room, 'room_updated');
    room.teams[side].members.forEach((m) => {
      io.to(m.id).emit('captain_changed', { newCaptainId: targetMemberId, newCaptainName: target.name });
    });
    callback?.({ ok: true });
  });

  socket.on('rematch', () => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || room.teams[side].captainId !== socket.id) return;

    if (room.botTimer) clearTimeout(room.botTimer);
    room.chess = new Chess();
    room.suggestions = { w: [], b: [] };
    room.winnerSide = null;
    room.endReason = null;
    room.ratingsApplied = false;
    room.status = (room.aiEnabled || (room.teams.w.members.length > 0 && room.teams.b.members.length > 0)) ? 'active' : 'waiting';

    emitStateToRoom(room, 'room_updated');
    triggerBotIfNeeded(roomId);
  });

  socket.on('team_chat', ({ text }) => {
    const { roomId, side, playerName } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || !text || !text.trim()) return;
    const msg = {
      sender: playerName,
      isCaptain: room.teams[side].captainId === socket.id,
      text: text.trim().slice(0, 200),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    room.teams[side].members.forEach((m) => {
      io.to(m.id).emit('team_chat_message', msg);
    });
  });

  // Strict team-only WebRTC voice lifecycle
  socket.on('voice_join', (callback) => {
    const { roomId, side, playerName } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return callback?.({ error: 'Room not found.' });
    const team = room.teams[side];
    const member = team.members.find((m) => m.id === socket.id);
    if (!member) return callback?.({ error: 'Not on team.' });

    member.inVoice = true;
    member.muted = false;
    member.speaking = false;

    const voicePeers = team.members
      .filter((m) => m.id !== socket.id && m.inVoice)
      .map((m) => ({ id: m.id, name: m.name }));

    // Notify existing voice-connected teammates
    voicePeers.forEach((peer) => {
      io.to(peer.id).emit('voice_peer_joined', { peerId: socket.id, peerName: playerName });
    });

    emitStateToRoom(room, 'room_updated');
    callback?.({ ok: true, peers: voicePeers });
  });

  socket.on('voice_leave', () => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const team = room.teams[side];
    const member = team.members.find((m) => m.id === socket.id);
    if (!member) return;
    member.inVoice = false;
    member.muted = false;
    member.speaking = false;
    team.members.forEach((m) => {
      if (m.id !== socket.id) io.to(m.id).emit('voice_peer_left', { peerId: socket.id });
    });
    emitStateToRoom(room, 'room_updated');
  });

  socket.on('webrtc_signal', ({ targetId, signal }) => {
    const { roomId, side, playerName } = socket.data || {};
    if (!roomId || !side || !targetId || !signal) return;
    const room = rooms.get(roomId);
    if (!room || !room.teams[side]) return;
    const isSameTeam = room.teams[side].members.some((m) => m.id === targetId);
    if (!isSameTeam) return;

    io.to(targetId).emit('webrtc_signal', {
      senderId: socket.id,
      senderName: playerName,
      signal
    });
  });

  socket.on('voice_mute_status', ({ muted }) => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const member = room.teams[side].members.find((m) => m.id === socket.id);
    if (member) {
      member.muted = !!muted;
      if (member.muted) member.speaking = false;
      emitStateToRoom(room, 'room_updated');
    }
  });

  socket.on('voice_speaking', ({ speaking }) => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const member = room.teams[side].members.find((m) => m.id === socket.id);
    if (!member || !member.inVoice || member.muted) return;
    const nextState = !!speaking;
    if (member.speaking === nextState) return;
    member.speaking = nextState;
    room.teams[side].members.forEach((m) => {
      io.to(m.id).emit('voice_speaking_update', { memberId: socket.id, speaking: nextState });
    });
  });

  socket.on('leave_room', () => {
    removeSocketFromRoom(socket);
  });

  socket.on('disconnect', () => {
    removeSocketFromRoom(socket);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`==========================================================`);
  console.log(`  TEAM COMMANDER CHESS APP SERVER RUNNING ON PORT ${PORT}`);
  console.log(`==========================================================`);
});
