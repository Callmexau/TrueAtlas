import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';
import { DATA_DIR } from './config.js';

const CHESS_STATE_PATH = path.join(DATA_DIR, 'chess.json');

let game = new Chess();
let difficulty = 'normal'; // 'facile' | 'normal' | 'tactique'
let playerColor = 'w';
let uiNotifier = null;

export function setChessNotifier(fn) {
  uiNotifier = fn;
}

function notifyUi(eventType = 'chess_update') {
  if (uiNotifier) {
    uiNotifier({ type: eventType, state: getChessState() });
  }
}

function loadSavedGame() {
  try {
    if (fs.existsSync(CHESS_STATE_PATH)) {
      const data = JSON.parse(fs.readFileSync(CHESS_STATE_PATH, 'utf8'));
      if (data.fen) {
        game = new Chess(data.fen);
        difficulty = data.difficulty || 'normal';
        playerColor = data.playerColor || 'w';
      }
    }
  } catch {
    game = new Chess();
  }
}

function saveGame() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(
    CHESS_STATE_PATH,
    JSON.stringify(
      {
        fen: game.fen(),
        pgn: game.pgn(),
        difficulty,
        playerColor,
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    ),
    'utf8'
  );
}

loadSavedGame();

// Piece values & simple piece-square tables (from White's perspective, rank 8 -> rank 1)
const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

const CENTER_BONUS = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [5, 10, 10, -10, -10, 10, 10, 5],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [0, 0, 0, 22, 22, 0, 0, 0],
  [5, 5, 12, 26, 26, 12, 5, 5],
  [10, 10, 16, 18, 18, 16, 10, 10],
  [25, 25, 25, 25, 25, 25, 25, 25],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

function evaluateBoard(chess) {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -99999 : 99999;
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition()) {
    return 0;
  }

  const board = chess.board();
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const base = PIECE_VALUE[sq.type] || 0;
      const posRow = sq.color === 'w' ? r : 7 - r;
      const posBonus = sq.type === 'k' ? 0 : CENTER_BONUS[posRow]?.[c] || 0;
      const val = base + posBonus;
      score += sq.color === 'w' ? val : -val;
    }
  }
  return score;
}

function minimax(chess, depth, alpha, beta, maximizingWhite) {
  if (depth === 0 || chess.isGameOver()) {
    return { score: evaluateBoard(chess) };
  }

  const moves = chess.moves({ verbose: true });
  // Order captures first for better alpha-beta pruning
  moves.sort((a, b) => (b.captured ? 1 : 0) - (a.captured ? 1 : 0));

  let bestMove = moves[0];
  if (maximizingWhite) {
    let maxEval = -Infinity;
    for (const m of moves) {
      chess.move(m);
      const { score } = minimax(chess, depth - 1, alpha, beta, false);
      chess.undo();
      if (score > maxEval) {
        maxEval = score;
        bestMove = m;
      }
      alpha = Math.max(alpha, score);
      if (beta <= alpha) break;
    }
    return { score: maxEval, move: bestMove };
  } else {
    let minEval = Infinity;
    for (const m of moves) {
      chess.move(m);
      const { score } = minimax(chess, depth - 1, alpha, beta, true);
      chess.undo();
      if (score < minEval) {
        minEval = score;
        bestMove = m;
      }
      beta = Math.min(beta, score);
      if (beta <= alpha) break;
    }
    return { score: minEval, move: bestMove };
  }
}

export function pickAtlasMove() {
  if (game.isGameOver()) return null;
  const depth = difficulty === 'facile' ? 1 : difficulty === 'tactique' ? 3 : 2;
  const maximizingWhite = game.turn() === 'w';
  const { move } = minimax(game, depth, -Infinity, Infinity, maximizingWhite);
  if (!move) return null;
  const played = game.move(move);
  saveGame();
  return played;
}

/**
 * Parses French/English SAN or coordinate chess moves (e.g. "Cf3", "cavalier en f3", "e2 e4", "petit roque").
 */
export function parseAndPlayUserMove(input) {
  if (typeof input === 'object' && input !== null && input.from && input.to) {
    const mv = game.move({ from: input.from, to: input.to, promotion: input.promotion || 'q' });
    saveGame();
    return mv;
  }

  const raw = String(input || '').trim();
  if (!raw) throw new Error('Coup vide.');

  // 1. Direct SAN attempt
  try {
    const direct = game.move(raw);
    if (direct) {
      saveGame();
      return direct;
    }
  } catch {
    // continue parsing
  }

  const lower = raw
    .toLowerCase()
    .replace(/['’]/g, ' ')
    .replace(/\ben\b|\bvers\b|\bsur\b|\bà\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 2. Castling in French
  if (/petit\s*roque|roque\s*court|0-0|o-o/.test(lower)) {
    const mv = game.move('O-O');
    saveGame();
    return mv;
  }
  if (/grand\s*roque|roque\s*long|0-0-0|o-o-o/.test(lower)) {
    const mv = game.move('O-O-O');
    saveGame();
    return mv;
  }

  // 3. Coordinate pair (e2e4 or e2 e4)
  const coordMatch = lower.match(/([a-h][1-8])\s*[-to ]*\s*([a-h][1-8])/);
  if (coordMatch) {
    const mv = game.move({ from: coordMatch[1], to: coordMatch[2], promotion: 'q' });
    saveGame();
    return mv;
  }

  // 4. French spoken piece + square
  const pieceMap = [
    [/cavalier|cheval/, 'N'],
    [/fou/, 'B'],
    [/tour/, 'R'],
    [/dame|reine/, 'Q'],
    [/roi/, 'K'],
    [/pion/, ''],
  ];

  let prefix = '';
  for (const [regex, letter] of pieceMap) {
    if (regex.test(lower)) {
      prefix = letter;
      break;
    }
  }

  // Also support French uppercase SAN letters (C, F, T, D, R)
  if (!prefix && /^[CFTDR][a-h1-8x+#=]+$/.test(raw)) {
    const frToEn = { C: 'N', F: 'B', T: 'R', D: 'Q', R: 'K' };
    const converted = frToEn[raw[0]] + raw.slice(1);
    const mv = game.move(converted);
    saveGame();
    return mv;
  }

  const sqMatch = lower.match(/([a-h])\s*([1-8])/);
  if (sqMatch) {
    const targetSq = `${sqMatch[1]}${sqMatch[2]}`;
    const candidate = `${prefix}${targetSq}`;
    try {
      const mv = game.move(candidate);
      saveGame();
      return mv;
    } catch {
      // Try capture notation (e.g. Nxf3 or exd5)
      const captureMatch = game
        .moves({ verbose: true })
        .find((m) => m.to === targetSq && (!prefix || m.piece.toUpperCase() === prefix));
      if (captureMatch) {
        const mv = game.move(captureMatch);
        saveGame();
        return mv;
      }
    }
  }

  throw new Error(`Coup illégal ou incompris : "${raw}".`);
}

export function getChessState() {
  const history = game.history({ verbose: true });
  const lastMove = history[history.length - 1] || null;
  let statusText = game.turn() === 'w' ? 'Trait aux Blancs' : 'Trait aux Noirs';
  if (game.isCheckmate()) {
    statusText = game.turn() === 'w' ? 'Échec et mat — Victoire des Noirs' : 'Échec et mat — Victoire des Blancs';
  } else if (game.isDraw()) {
    statusText = 'Partie nulle';
  } else if (game.inCheck()) {
    statusText += ' (Échec !)';
  }

  return {
    fen: game.fen(),
    turn: game.turn(),
    playerColor,
    difficulty,
    inCheck: game.inCheck(),
    isGameOver: game.isGameOver(),
    isCheckmate: game.isCheckmate(),
    isDraw: game.isDraw(),
    statusText,
    lastMove: lastMove ? { from: lastMove.from, to: lastMove.to, san: lastMove.san } : null,
    moveCount: history.length,
    recentMoves: history.slice(-10).map((m) => m.san),
    legalMoves: game.moves({ verbose: true }).map((m) => ({
      from: m.from,
      to: m.to,
      san: m.san,
      piece: m.piece,
      flags: m.flags,
    })),
  };
}

export function startNewChessGame({ color = 'w', level = 'normal' } = {}) {
  game = new Chess();
  playerColor = color === 'b' ? 'b' : 'w';
  difficulty = ['facile', 'normal', 'tactique'].includes(level) ? level : 'normal';
  let atlasFirstMove = null;
  if (playerColor === 'b') {
    atlasFirstMove = pickAtlasMove();
  }
  saveGame();
  notifyUi('chess_open');
  return {
    started: true,
    playerColor,
    difficulty,
    atlasFirstMove: atlasFirstMove ? atlasFirstMove.san : null,
    state: getChessState(),
  };
}

export function playTurnAgainstAtlas(userMoveInput) {
  if (game.isGameOver()) {
    return { error: 'La partie est terminée. Lance une nouvelle partie.', state: getChessState() };
  }
  if (game.turn() !== playerColor) {
    const atlasMove = pickAtlasMove();
    notifyUi('chess_open');
    return {
      userMove: null,
      atlasMove: atlasMove ? { san: atlasMove.san, from: atlasMove.from, to: atlasMove.to } : null,
      state: getChessState(),
    };
  }

  const userMove = parseAndPlayUserMove(userMoveInput);
  let atlasMove = null;
  if (!game.isGameOver()) {
    atlasMove = pickAtlasMove();
  }
  notifyUi('chess_open');

  return {
    userMove: { san: userMove.san, from: userMove.from, to: userMove.to },
    atlasMove: atlasMove ? { san: atlasMove.san, from: atlasMove.from, to: atlasMove.to } : null,
    state: getChessState(),
  };
}
