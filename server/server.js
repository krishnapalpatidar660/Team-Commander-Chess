const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Chess } = require('chess.js');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(express.static(path.join(__dirname, '../mobile-app/www')));

const rooms = new Map();
const playerRatings = new Map();
const teamRatings = new Map();

function getOrCreatePlayer(name) {
  const key = name.trim().toLowerCase();
  if (!playerRatings.has(key)) {
    playerRatings.set(key, { displayName: name.trim(), rating: 1200, wins: 0, losses: 0 });
  }
  return playerRatings.get(key);
}

function getOrCreateTeam(teamName) {
  const key = teamName.trim().toLowerCase();
  if (!teamRatings.has(key)) {
    teamRatings.set(key, { displayName: teamName.trim(), rating: 1200, wins: 0, losses: 0 });
  }
  return teamRatings.get(key);
}

function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return rooms.has(id) ? generateRoomId() : id;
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

function getPublicRoomState(room) {
  const serializeTeam = (side) => {
    const team = room.teams[side];
    const isBotActive = team.members.length === 0;
    const displayName = isBotActive
      ? `Grandmaster Automaton (${room.botDifficulty.toUpperCase()} AI)`
      : team.name;
    const teamStats = getOrCreateTeam(isBotActive ? `bot_${room.botDifficulty}` : team.name);
    return {
      name: displayName,
      isBot: isBotActive,
      botDifficulty: room.botDifficulty,
      rating: isBotActive ? (room.botDifficulty === 'hard' ? 1650 : room.botDifficulty === 'medium' ? 1350 : 1050) : teamStats.rating,
      wins: teamStats.wins,
      losses: teamStats.losses,
      captainId: team.captainId,
      members: isBotActive
        ? [{
            id: 'BOT_CAPTAIN',
            name: `Clockwork Master (${room.botDifficulty})`,
            isCaptain: true,
            isBot: true,
            rating: room.botDifficulty === 'hard' ? 1650 : room.botDifficulty === 'medium' ? 1350 : 1050,
            wins: 0,
            losses: 0,
            muted: true
          }]
        : team.members.map((m) => {
            const pStats = getOrCreatePlayer(m.name);
            return {
              id: m.id,
              name: m.name,
              isCaptain: m.id === team.captainId,
              isBot: false,
              rating: pStats.rating,
              wins: pStats.wins,
              losses: pStats.losses,
              muted: m.muted
            };
          })
    };
  };

  return {
    roomId: room.roomId,
    fen: room.chess.fen(),
    turn: room.chess.turn(),
    history: room.chess.history({ verbose: true }),
    inCheck: room.chess.inCheck(),
    isGameOver: room.chess.isGameOver(),
    winnerSide: room.winnerSide,
    endReason: room.endReason,
    botDifficulty: room.botDifficulty,
    teams: { w: serializeTeam('w'), b: serializeTeam('b') },
    suggestions: room.suggestions[room.chess.turn()] || []
  };
}

function applyMatchRatings(room, winnerSide) {
  if (room.ratingsApplied || !winnerSide) return;
  room.ratingsApplied = true;
  const loserSide = winnerSide === 'w' ? 'b' : 'w';
  const winIsBot = room.teams[winnerSide].members.length === 0;
  const loseIsBot = room.teams[loserSide].members.length === 0;
  const winKey = winIsBot ? `bot_${room.botDifficulty}` : room.teams[winnerSide].name;
  const loseKey = loseIsBot ? `bot_${room.botDifficulty}` : room.teams[loserSide].name;
  const winTeamStats = getOrCreateTeam(winKey);
  const loseTeamStats = getOrCreateTeam(loseKey);
  const expectedWin = 1 / (1 + Math.pow(10, (loseTeamStats.rating - winTeamStats.rating) / 400));
  const delta = Math.max(10, Math.round(32 * (1 - expectedWin)));

  if (!winIsBot) {
    winTeamStats.rating += delta;
    winTeamStats.wins += 1;
    room.teams[winnerSide].members.forEach((m) => {
      const p = getOrCreatePlayer(m.name);
      const isCap = m.id === room.teams[winnerSide].captainId;
      p.rating += isCap ? Math.round(delta * 1.25) : delta;
      p.wins += 1;
    });
  }
  if (!loseIsBot) {
    loseTeamStats.rating = Math.max(100, loseTeamStats.rating - delta);
    loseTeamStats.losses += 1;
    room.teams[loserSide].members.forEach((m) => {
      const p = getOrCreatePlayer(m.name);
      p.rating = Math.max(100, p.rating - delta);
      p.losses += 1;
    });
  }
  return { delta, winTeamStats, loseTeamStats, winIsBot, loseIsBot };
}

function triggerBotIfNeeded(roomId) {
  const room = rooms.get(roomId);
  if (!room || room.chess.isGameOver()) return;
  const currentTurn = room.chess.turn();
  if (room.teams[currentTurn].members.length > 0) return;

  if (room.botTimer) clearTimeout(room.botTimer);
  room.botTimer = setTimeout(() => {
    const freshRoom = rooms.get(roomId);
    if (!freshRoom || freshRoom.chess.isGameOver()) return;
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
      }
    }

    io.to(roomId).emit('move_executed', {
      move: executed,
      byBot: true,
      state: getPublicRoomState(freshRoom),
      ratingSummary
    });
  }, 800);
}

io.on('connection', (socket) => {
  socket.on('create_room', ({ playerName, teamName, botDifficulty }, callback) => {
    if (!playerName || !teamName) return callback({ error: 'Player name and Team name are required.' });
    const roomId = generateRoomId();
    getOrCreatePlayer(playerName);
    getOrCreateTeam(teamName);
    const validDiff = ['easy', 'medium', 'hard'].includes(botDifficulty) ? botDifficulty : 'medium';

    const room = {
      roomId,
      chess: new Chess(),
      botDifficulty: validDiff,
      botTimer: null,
      teams: {
        w: { name: teamName.trim(), captainId: socket.id, members: [{ id: socket.id, name: playerName.trim(), muted: false }] },
        b: { name: 'Challenger Club', captainId: null, members: [] }
      },
      suggestions: { w: [], b: [] },
      winnerSide: null,
      endReason: null,
      ratingsApplied: false
    };

    rooms.set(roomId, room);
    socket.join(roomId);
    socket.data = { roomId, side: 'w', playerName: playerName.trim() };
    callback({ ok: true, roomId, side: 'w', state: getPublicRoomState(room) });
  });

  socket.on('join_room', ({ roomId, playerName, teamName, preferredSide }, callback) => {
    const cleanId = (roomId || '').trim().toUpperCase();
    const room = rooms.get(cleanId);
    if (!room) return callback({ error: 'Table not found. Check your 6-digit Game ID.' });
    if (!playerName) return callback({ error: 'Player name is required.' });

    getOrCreatePlayer(playerName);
    let side = preferredSide;
    if (side !== 'w' && side !== 'b') {
      side = room.teams.b.members.length <= room.teams.w.members.length ? 'b' : 'w';
    }

    const team = room.teams[side];
    if (team.members.length === 0 && teamName && teamName.trim()) {
      team.name = teamName.trim();
      getOrCreateTeam(team.name);
    }

    team.members.push({ id: socket.id, name: playerName.trim(), muted: false });
    if (!team.captainId) team.captainId = socket.id;

    socket.join(cleanId);
    socket.data = { roomId: cleanId, side, playerName: playerName.trim() };

    const teammates = team.members.filter((m) => m.id !== socket.id).map((m) => ({ id: m.id, name: m.name }));
    teammates.forEach((tm) => {
      io.to(tm.id).emit('voice_peer_joined', { peerId: socket.id, peerName: playerName.trim() });
    });

    io.to(cleanId).emit('room_updated', getPublicRoomState(room));
    callback({ ok: true, roomId: cleanId, side, teammates, state: getPublicRoomState(room) });
  });

  socket.on('set_bot_difficulty', ({ difficulty }) => {
    const { roomId } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    if (['easy', 'medium', 'hard'].includes(difficulty)) {
      room.botDifficulty = difficulty;
      io.to(roomId).emit('room_updated', getPublicRoomState(room));
    }
  });

  socket.on('suggest_move', ({ from, to, promotion }) => {
    const { roomId, side, playerName } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || room.chess.isGameOver() || room.chess.turn() !== side) return;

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
        promotion: promotion || 'q',
        timestamp: Date.now()
      });
      room.suggestions[side] = filtered;

      room.teams[side].members.forEach((m) => {
        io.to(m.id).emit('team_suggestions_updated', { suggestions: room.suggestions[side] });
      });
    } catch (e) {}
  });

  socket.on('captain_play_move', ({ from, to, promotion }, callback) => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || room.chess.isGameOver()) return;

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
        }
      }

      io.to(roomId).emit('move_executed', {
        move,
        byBot: false,
        state: getPublicRoomState(room),
        ratingSummary
      });

      if (callback) callback({ ok: true });
      triggerBotIfNeeded(roomId);
    } catch (err) {
      if (callback) callback({ error: 'Invalid move.' });
    }
  });

  socket.on('transfer_captain', ({ targetMemberId }) => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const team = room.teams[side];
    if (team.captainId !== socket.id) return;
    if (team.members.some((m) => m.id === targetMemberId)) {
      team.captainId = targetMemberId;
      io.to(roomId).emit('room_updated', getPublicRoomState(room));
    }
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

    io.to(roomId).emit('room_updated', getPublicRoomState(room));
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

  socket.on('webrtc_signal', ({ targetId, signal }) => {
    const { roomId, side, playerName } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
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
      io.to(roomId).emit('room_updated', getPublicRoomState(room));
    }
  });

  socket.on('disconnect', () => {
    const { roomId, side } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;

    const team = room.teams[side];
    team.members = team.members.filter((m) => m.id !== socket.id);
    team.members.forEach((m) => {
      io.to(m.id).emit('voice_peer_left', { peerId: socket.id });
    });

    if (team.captainId === socket.id) {
      team.captainId = team.members.length > 0 ? team.members[0].id : null;
    }

    if (room.teams.w.members.length === 0 && room.teams.b.members.length === 0) {
      if (room.botTimer) clearTimeout(room.botTimer);
      rooms.delete(roomId);
    } else {
      io.to(roomId).emit('room_updated', getPublicRoomState(room));
      triggerBotIfNeeded(roomId);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`==========================================================`);
  console.log(`  TEAM COMMANDER CHESS APP SERVER RUNNING ON PORT ${PORT}`);
  console.log(`==========================================================`);
});
