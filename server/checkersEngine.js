import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const STATE_PATH = path.join(DATA_DIR, 'checkers.json');
const DIRECTIONS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

let board = createInitialBoard();
let turn = 'w';
let playerColor = 'w';
let difficulty = 'normal';
let history = [];
let positionHistory = [];
let lastMove = null;
let uiNotifier = null;

function createInitialBoard() {
  const position = Array.from({ length: 10 }, () => Array(10).fill(null));
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 10; col++) {
      if ((row + col) % 2 === 1) position[row][col] = { color: 'b', king: false };
    }
  }
  for (let row = 6; row < 10; row++) {
    for (let col = 0; col < 10; col++) {
      if ((row + col) % 2 === 1) position[row][col] = { color: 'w', king: false };
    }
  }
  return position;
}

function cloneBoard(position) {
  return position.map((row) => row.map((piece) => (piece ? { ...piece } : null)));
}

function inBounds(row, col) {
  return row >= 0 && row < 10 && col >= 0 && col < 10;
}

function squareName(row, col) {
  return `${String.fromCharCode(97 + col)}${10 - row}`;
}

function squareNumber(row, col) {
  return row * 5 + Math.floor(col / 2) + 1;
}

function parseSquare(input) {
  const match = String(input).match(/^([a-j])(10|[1-9])$/i);
  if (!match) return null;
  const row = 10 - Number(match[2]);
  const col = match[1].toLowerCase().charCodeAt(0) - 97;
  return inBounds(row, col) && (row + col) % 2 === 1 ? { row, col } : null;
}

function isPromotionRow(row, color) {
  return (color === 'w' && row === 0) || (color === 'b' && row === 9);
}

function getCaptureSequences(position, row, col, piece, steps = [], visited = new Set([squareName(row, col)])) {
  const captures = [];

  for (const [dr, dc] of DIRECTIONS) {
    if (!piece.king) {
      const victimRow = row + dr;
      const victimCol = col + dc;
      const landingRow = row + dr * 2;
      const landingCol = col + dc * 2;
      if (
        !inBounds(landingRow, landingCol) ||
        position[victimRow]?.[victimCol]?.color === piece.color ||
        !position[victimRow]?.[victimCol] ||
        position[landingRow][landingCol]
      ) continue;
      captures.push({
        landingRow,
        landingCol,
        victimRow,
        victimCol,
        victim: position[victimRow][victimCol],
      });
      continue;
    }

    let scanRow = row + dr;
    let scanCol = col + dc;
    while (inBounds(scanRow, scanCol) && !position[scanRow][scanCol]) {
      scanRow += dr;
      scanCol += dc;
    }
    if (
      !inBounds(scanRow, scanCol) ||
      position[scanRow][scanCol].color === piece.color
    ) continue;

    const victimRow = scanRow;
    const victimCol = scanCol;
    scanRow += dr;
    scanCol += dc;
    while (inBounds(scanRow, scanCol) && !position[scanRow][scanCol]) {
      captures.push({
        landingRow: scanRow,
        landingCol: scanCol,
        victimRow,
        victimCol,
        victim: position[victimRow][victimCol],
      });
      scanRow += dr;
      scanCol += dc;
    }
  }

  const continuations = [];
  for (const capture of captures) {
    const landing = squareName(capture.landingRow, capture.landingCol);
    if (visited.has(landing)) continue;

    const from = squareName(row, col);
    const to = landing;
    position[row][col] = null;
    position[capture.victimRow][capture.victimCol] = null;
    position[capture.landingRow][capture.landingCol] = piece;
    const nextSteps = [...steps, {
      from,
      to,
      captured: squareName(capture.victimRow, capture.victimCol),
      capturedKing: capture.victim.king,
    }];
    const nextVisited = new Set(visited);
    nextVisited.add(landing);

    continuations.push(...getCaptureSequences(position, capture.landingRow, capture.landingCol, piece, nextSteps, nextVisited));

    position[capture.landingRow][capture.landingCol] = null;
    position[capture.victimRow][capture.victimCol] = capture.victim;
    position[row][col] = piece;
  }

  if (continuations.length) return continuations;
  return steps.length ? [{ steps }] : [];
}

function getSimpleMoves(position, row, col, piece) {
  const moves = [];
  for (const [dr, dc] of DIRECTIONS) {
    if (!piece.king) {
      const forward = piece.color === 'w' ? -1 : 1;
      if (dr !== forward) continue;
      const nextRow = row + dr;
      const nextCol = col + dc;
      if (inBounds(nextRow, nextCol) && !position[nextRow][nextCol]) {
        moves.push({ steps: [{ from: squareName(row, col), to: squareName(nextRow, nextCol) }] });
      }
      continue;
    }

    let nextRow = row + dr;
    let nextCol = col + dc;
    while (inBounds(nextRow, nextCol) && !position[nextRow][nextCol]) {
      moves.push({ steps: [{ from: squareName(row, col), to: squareName(nextRow, nextCol) }] });
      nextRow += dr;
      nextCol += dc;
    }
  }
  return moves;
}

function getLegalTurns(position, color) {
  const captureTurns = [];
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 10; col++) {
      const piece = position[row][col];
      if (piece?.color === color) {
        captureTurns.push(...getCaptureSequences(position, row, col, piece));
      }
    }
  }

  if (captureTurns.length) {
    const maxCaptures = Math.max(...captureTurns.map((move) => move.steps.length));
    return captureTurns.filter((move) => move.steps.length === maxCaptures);
  }

  const simpleTurns = [];
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 10; col++) {
      const piece = position[row][col];
      if (piece?.color === color) simpleTurns.push(...getSimpleMoves(position, row, col, piece));
    }
  }
  return simpleTurns;
}

function routeFor(move) {
  return [move.steps[0].from, ...move.steps.map((step) => step.to)];
}

function notationFor(move) {
  const separator = move.steps[0]?.captured ? 'x' : '-';
  return routeFor(move).map((square) => {
    const cell = parseSquare(square);
    return squareNumber(cell.row, cell.col);
  }).join(separator);
}

function applyTurn(position, move) {
  const next = cloneBoard(position);
  let piece = next[parseSquare(move.steps[0].from).row][parseSquare(move.steps[0].from).col];
  for (const step of move.steps) {
    const from = parseSquare(step.from);
    const to = parseSquare(step.to);
    if (step.captured) {
      const captured = parseSquare(step.captured);
      next[captured.row][captured.col] = null;
    }
    next[from.row][from.col] = null;
    next[to.row][to.col] = piece;
  }
  const destination = parseSquare(move.steps[move.steps.length - 1].to);
  if (!piece.king && isPromotionRow(destination.row, piece.color)) {
    piece = { ...piece, king: true };
    next[destination.row][destination.col] = piece;
  }
  return next;
}

function countPieces(position, color) {
  return position.flat().filter((piece) => piece?.color === color).length;
}

function getPositionKey(position, sideToMove) {
  const pieces = position.flat().map((piece) => {
    if (!piece) return '.';
    const color = piece.color === 'w' ? 'W' : 'B';
    return piece.king ? color : color.toLowerCase();
  }).join('');
  return `${pieces}:${sideToMove}`;
}

function evaluatePosition(position, perspective) {
  let score = 0;
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 10; col++) {
      const piece = position[row][col];
      if (!piece) continue;
      const sign = piece.color === perspective ? 1 : -1;
      const progress = piece.color === 'w' ? 9 - row : row;
      const centerBonus = 4.5 - (Math.abs(col - 4.5) + Math.abs(row - 4.5)) / 2;
      score += sign * ((piece.king ? 300 : 100 + progress * 3) + centerBonus);
    }
  }
  return score;
}

function search(position, color, perspective, depth, alpha, beta, context) {
  context.nodes += 1;
  const mine = countPieces(position, perspective);
  const theirs = countPieces(position, perspective === 'w' ? 'b' : 'w');
  if (mine === 0) return -100_000 - depth;
  if (theirs === 0) return 100_000 + depth;

  const moves = getLegalTurns(position, color);
  if (moves.length === 0) return color === perspective ? -100_000 - depth : 100_000 + depth;
  if (depth === 0 || context.nodes >= context.nodeLimit) return evaluatePosition(position, perspective);

  const maximizing = color === perspective;
  const orderedMoves = moves
    .map((move) => ({
      move,
      score: move.steps.length > 1
        ? move.steps.length * 100 + move.steps.filter((step) => step.capturedKing).length * 40
        : evaluatePosition(applyTurn(position, move), perspective) * (maximizing ? 1 : -1),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, context.branchLimit);

  let best = maximizing ? -Infinity : Infinity;
  for (const { move } of orderedMoves) {
    const score = search(
      applyTurn(position, move),
      perspective === 'w' ? 'b' : 'w',
      perspective,
      depth - 1,
      alpha,
      beta,
      context
    );
    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (beta <= alpha || context.nodes >= context.nodeLimit) break;
  }
  return best;
}

function chooseAtlasTurn() {
  const moves = getLegalTurns(board, turn);
  if (!moves.length) return null;

  const settings = {
    facile: { depth: 1, nodeLimit: 300, branchLimit: 8 },
    normal: { depth: 2, nodeLimit: 1_200, branchLimit: 12 },
    tactique: { depth: 3, nodeLimit: 3_500, branchLimit: 16 },
  }[difficulty];
  const context = { nodes: 0, ...settings };
  let bestMove = moves[0];
  let bestScore = -Infinity;

  for (const move of moves) {
    const score = search(
      applyTurn(board, move),
      playerColor,
      turn,
      settings.depth - 1,
      -Infinity,
      Infinity,
      context
    );
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    if (context.nodes >= context.nodeLimit) break;
  }
  return bestMove;
}

function playMove(move) {
  board = applyTurn(board, move);
  const path = routeFor(move);
  const captureCount = move.steps.filter((step) => step.captured).length;
  const isCapture = captureCount > 0;
  const notation = notationFor(move);
  lastMove = { path, captureCount, notation };
  history.push(notation);
  turn = turn === 'w' ? 'b' : 'w';
  positionHistory.push(getPositionKey(board, turn));
  if (positionHistory.length > 150) positionHistory.shift();
  saveGame();
  return { path, captureCount, notation };
}

function getWinner() {
  if (countPieces(board, turn) === 0 || getLegalTurns(board, turn).length === 0) {
    return turn === 'w' ? 'b' : 'w';
  }
  return null;
}

function getGameResult(winner = getWinner()) {
  if (winner) return { winner, drawReason: null };
  const currentPosition = getPositionKey(board, turn);
  const repetitions = positionHistory.filter((position) => position === currentPosition).length;
  return repetitions >= 3
    ? { winner: null, drawReason: 'Position répétée trois fois' }
    : null;
}

function notifyUi() {
  if (uiNotifier) uiNotifier({ type: 'checkers_open', state: getCheckersState() });
}

function saveGame() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify({
    board,
    turn,
    playerColor,
    difficulty,
    history,
    positionHistory,
    lastMove,
  }, null, 2), 'utf8');
}

function loadGame() {
  try {
    const saved = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    if (Array.isArray(saved.board) && saved.board.length === 10 && saved.board.every((row) => Array.isArray(row) && row.length === 10)) {
      board = saved.board;
      turn = saved.turn === 'b' ? 'b' : 'w';
      playerColor = saved.playerColor === 'b' ? 'b' : 'w';
      difficulty = ['facile', 'normal', 'tactique'].includes(saved.difficulty) ? saved.difficulty : 'normal';
      history = Array.isArray(saved.history) ? saved.history : [];
      positionHistory = Array.isArray(saved.positionHistory) ? saved.positionHistory : [];
      lastMove = saved.lastMove || null;
      if (!positionHistory.length) positionHistory.push(getPositionKey(board, turn));
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      board = createInitialBoard();
      turn = 'w';
      playerColor = 'w';
      difficulty = 'normal';
      history = [];
      positionHistory = [getPositionKey(board, turn)];
      lastMove = null;
    }
  }
}

function parseMoveInput(input) {
  if (Array.isArray(input)) return input.map((square) => String(square).toLowerCase());
  if (input && typeof input === 'object' && input.from && input.to) {
    return [String(input.from).toLowerCase(), String(input.to).toLowerCase()];
  }
  const raw = String(input || '').toLowerCase();
  const coordinateSquares = raw.match(/[a-j](?:10|[1-9])/g);
  if (coordinateSquares?.length >= 2) return coordinateSquares;
  const numbers = raw.match(/\b(?:[1-4]?\d|50)\b/g);
  if (numbers?.length >= 2) {
    return numbers.slice(0, 20).map((number) => {
      const value = Number(number);
      if (value < 1 || value > 50) throw new Error('Une case de dames doit être comprise entre 1 et 50.');
      const row = Math.floor((value - 1) / 5);
      const slot = (value - 1) % 5;
      const col = row % 2 === 0 ? slot * 2 + 1 : slot * 2;
      return squareName(row, col);
    });
  }
  throw new Error('Coup incompris. Indiquez la suite de cases, par exemple 31x22x13 ou b6-c5.');
}

function describeTurn(move) {
  return {
    from: move.steps[0].from,
    to: move.steps[move.steps.length - 1].to,
    path: routeFor(move),
    notation: notationFor(move),
    captures: move.steps.filter((step) => step.captured).length,
  };
}

export function getLegalCheckersMovesForPosition(position, color) {
  return getLegalTurns(position, color).map(describeTurn);
}

export function setCheckersNotifier(notifier) {
  uiNotifier = notifier;
}

export function getCheckersState() {
  const winner = getWinner();
  const result = getGameResult(winner);
  const legalMoves = result ? [] : getLegalTurns(board, turn).map(describeTurn);
  const statusText = result?.drawReason
    ? `Partie nulle — ${result.drawReason}`
    : winner
      ? winner === playerColor ? 'Partie terminée — Victoire du joueur' : 'Partie terminée — Victoire d’Atlas'
    : turn === playerColor ? 'À vous de jouer' : 'Atlas réfléchit';
  return {
    board: board.map((row) => row.map((piece) => piece ? { ...piece } : null)),
    turn,
    playerColor,
    difficulty,
    isGameOver: Boolean(result),
    isDraw: Boolean(result?.drawReason),
    winner,
    statusText,
    lastMove,
    moveCount: history.length,
    recentMoves: history.slice(-8),
    legalMoves,
    rules: 'Dames internationales — plateau 10×10, prises obligatoires, prise maximale et dames volantes.',
  };
}

export function startNewCheckersGame({ color = 'w', level = 'normal' } = {}) {
  board = createInitialBoard();
  playerColor = color === 'b' ? 'b' : 'w';
  turn = 'w';
  difficulty = ['facile', 'normal', 'tactique'].includes(level) ? level : 'normal';
  history = [];
  positionHistory = [getPositionKey(board, turn)];
  lastMove = null;
  let atlasMove = null;
  if (playerColor === 'b') atlasMove = playMove(chooseAtlasTurn());
  saveGame();
  notifyUi();
  return { started: true, atlasMove, state: getCheckersState() };
}

export function playTurnAgainstAtlas(input) {
  if (getGameResult()) throw new Error('La partie est terminée. Lancez une nouvelle partie.');
  if (turn !== playerColor) throw new Error('Atlas doit jouer avant votre prochain coup.');

  const suppliedPath = parseMoveInput(input);
  const legalTurns = getLegalTurns(board, turn);
  const matchingTurns = legalTurns.filter((move) => {
    const route = routeFor(move);
    return suppliedPath.length <= route.length && suppliedPath.every((square, index) => square === route[index]);
  });
  if (!matchingTurns.length) throw new Error('Coup illégal. Respectez les prises obligatoires et la prise maximale.');

  const distinctRoutes = [...new Set(matchingTurns.map((move) => routeFor(move).join(' ')))];
  if (distinctRoutes.length > 1 && suppliedPath.length < distinctRoutes[0].split(' ').length) {
    throw new Error(`Précisez toute la prise : ${matchingTurns.map((move) => notationFor(move)).join(' ou ')}.`);
  }

  const userTurn = matchingTurns.find((move) => routeFor(move).length === suppliedPath.length) || matchingTurns[0];
  const userMove = playMove(userTurn);
  let atlasMove = null;
  if (!getGameResult()) {
    const chosen = chooseAtlasTurn();
    if (chosen) atlasMove = playMove(chosen);
  }
  notifyUi();
  return {
    userMove,
    atlasMove,
    state: getCheckersState(),
  };
}

loadGame();
