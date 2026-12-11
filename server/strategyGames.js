import { randomInt } from 'node:crypto';

const BOARD_SIZE = 10;
const FLEET_SIZES = [5, 4, 3, 3, 2];
const MINE_ROWS = 9;
const MINE_COLUMNS = 9;
const MINE_COUNT = 10;

let notifier = null;
let battleship = null;
let minesweeper = null;

export function setStrategyGamesNotifier(fn) {
  notifier = fn;
}

function publish(type, state) {
  if (notifier) notifier({ type, state });
}

function createGrid(rows, columns, factory) {
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) => factory(row, column))
  );
}

function createFleetBoard() {
  const board = createGrid(BOARD_SIZE, BOARD_SIZE, () => null);
  const ships = FLEET_SIZES.map((length) => ({ length, remaining: length }));

  for (let shipId = 0; shipId < ships.length; shipId += 1) {
    const length = ships[shipId].length;
    let placed = false;
    for (let attempt = 0; attempt < 1000 && !placed; attempt += 1) {
      const horizontal = randomInt(0, 2) === 0;
      const row = randomInt(0, BOARD_SIZE);
      const column = randomInt(0, BOARD_SIZE);
      if (horizontal ? column + length > BOARD_SIZE : row + length > BOARD_SIZE) continue;
      const cells = Array.from({ length }, (_, offset) => [
        row + (horizontal ? 0 : offset),
        column + (horizontal ? offset : 0),
      ]);
      if (cells.some(([cellRow, cellColumn]) => board[cellRow][cellColumn] !== null)) continue;
      for (const [cellRow, cellColumn] of cells) board[cellRow][cellColumn] = shipId;
      placed = true;
    }

    if (!placed) {
      throw new Error('Impossible de placer toute la flotte. Relancez une partie.');
    }
  }
  return { board, ships };
}

function normalizeBattleshipPosition(input) {
  const match = String(input || '').trim().match(/^([a-j])\s*(10|[1-9])$/i);
  if (!match) throw new Error('Indiquez une coordonnée de A1 à J10.');
  return {
    row: Number(match[2]) - 1,
    column: match[1].toUpperCase().charCodeAt(0) - 65,
    position: `${match[1].toUpperCase()}${match[2]}`,
  };
}

function battleshipStatus(game) {
  if (game.winner === 'player') return 'Victoire ! Toute la flotte adverse est coulée.';
  if (game.winner === 'atlas') return 'Atlas a coulé toute votre flotte. Relancez une partie.';
  return game.lastPlayerShot
    ? 'Atlas a riposté. À vous de choisir une coordonnée.'
    : 'Votre flotte est prête. Choisissez une coordonnée adverse.';
}

function publicBattleshipState() {
  if (!battleship) {
    return { started: false, statusText: 'Dites « lance une bataille navale » pour commencer.' };
  }
  const playerBoard = battleship.playerBoard.map((row, rowIndex) =>
    row.map((shipId, columnIndex) => ({
      ship: shipId !== null,
      shot: battleship.atlasShots[rowIndex][columnIndex],
      hit: battleship.atlasHits[rowIndex][columnIndex],
    }))
  );
  const opponentBoard = battleship.opponentShots.map((row, rowIndex) =>
    row.map((shot, columnIndex) => ({
      shot,
      hit: shot && battleship.opponentBoard[rowIndex][columnIndex] !== null,
    }))
  );
  return {
    started: true,
    size: BOARD_SIZE,
    playerBoard,
    opponentBoard,
    winner: battleship.winner,
    gameOver: Boolean(battleship.winner),
    lastPlayerShot: battleship.lastPlayerShot,
    lastAtlasShot: battleship.lastAtlasShot,
    statusText: battleshipStatus(battleship),
  };
}

export function battleshipGetState() {
  return publicBattleshipState();
}

export function battleshipNewGame() {
  const playerFleet = createFleetBoard();
  const opponentFleet = createFleetBoard();
  battleship = {
    playerBoard: playerFleet.board,
    playerShips: playerFleet.ships,
    opponentBoard: opponentFleet.board,
    opponentShips: opponentFleet.ships,
    opponentShots: createGrid(BOARD_SIZE, BOARD_SIZE, () => false),
    atlasShots: createGrid(BOARD_SIZE, BOARD_SIZE, () => false),
    atlasHits: createGrid(BOARD_SIZE, BOARD_SIZE, () => false),
    winner: null,
    lastPlayerShot: null,
    lastAtlasShot: null,
  };
  const state = publicBattleshipState();
  publish('battleship_open', state);
  return state;
}

function activeAiTargets() {
  const targets = new Set();
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let column = 0; column < BOARD_SIZE; column += 1) {
      if (!battleship.atlasHits[row][column]) continue;
      const shipId = battleship.playerBoard[row][column];
      if (shipId === null || battleship.playerShips[shipId].remaining <= 0) continue;
      for (const [nextRow, nextColumn] of [
        [row - 1, column], [row + 1, column], [row, column - 1], [row, column + 1],
      ]) {
        if (
          nextRow >= 0 && nextRow < BOARD_SIZE
          && nextColumn >= 0 && nextColumn < BOARD_SIZE
          && !battleship.atlasShots[nextRow][nextColumn]
        ) {
          targets.add(`${nextRow}:${nextColumn}`);
        }
      }
    }
  }
  return [...targets].map((target) => target.split(':').map(Number));
}

function chooseAtlasShot() {
  const targetCells = activeAiTargets();
  if (targetCells.length) return targetCells[randomInt(0, targetCells.length)];
  const available = [];
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let column = 0; column < BOARD_SIZE; column += 1) {
      if (!battleship.atlasShots[row][column]) available.push([row, column]);
    }
  }
  return available.length ? available[randomInt(0, available.length)] : null;
}

export function battleshipPlayMove(input) {
  if (!battleship) throw new Error('Dites d’abord « lance une bataille navale ».');
  if (battleship.winner) throw new Error('La partie est terminée. Lancez une nouvelle partie.');
  const target = normalizeBattleshipPosition(input);
  if (battleship.opponentShots[target.row][target.column]) {
    throw new Error(`La case ${target.position} a déjà été jouée.`);
  }

  const opponentShipId = battleship.opponentBoard[target.row][target.column];
  battleship.opponentShots[target.row][target.column] = true;
  battleship.lastPlayerShot = {
    position: target.position,
    hit: opponentShipId !== null,
    sunk: false,
  };
  if (opponentShipId !== null) {
    const ship = battleship.opponentShips[opponentShipId];
    ship.remaining -= 1;
    battleship.lastPlayerShot.sunk = ship.remaining === 0;
    if (battleship.opponentShips.every((item) => item.remaining === 0)) battleship.winner = 'player';
  }

  let atlasShot = null;
  if (!battleship.winner) {
    const targetCell = chooseAtlasShot();
    if (targetCell) {
      const [row, column] = targetCell;
      const playerShipId = battleship.playerBoard[row][column];
      battleship.atlasShots[row][column] = true;
      const hit = playerShipId !== null;
      battleship.atlasHits[row][column] = hit;
      atlasShot = `${String.fromCharCode(65 + column)}${row + 1}`;
      if (hit) {
        battleship.playerShips[playerShipId].remaining -= 1;
        if (battleship.playerShips.every((ship) => ship.remaining === 0)) battleship.winner = 'atlas';
      }
      battleship.lastAtlasShot = { position: atlasShot, hit };
    }
  }

  const state = publicBattleshipState();
  publish('battleship_update', state);
  return { playerShot: battleship.lastPlayerShot, atlasShot, state };
}

function parseMinePosition(input) {
  const match = String(input || '').trim().match(/^([a-i])\s*([1-9])$/i);
  if (!match) throw new Error('Indiquez une coordonnée de A1 à I9.');
  const row = Number(match[2]) - 1;
  const column = match[1].toUpperCase().charCodeAt(0) - 65;
  return { row, column, index: row * MINE_COLUMNS + column, position: `${match[1].toUpperCase()}${match[2]}` };
}

function mineNeighbors(index) {
  const row = Math.floor(index / MINE_COLUMNS);
  const column = index % MINE_COLUMNS;
  const neighbors = [];
  for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) {
    for (let columnOffset = -1; columnOffset <= 1; columnOffset += 1) {
      if (rowOffset === 0 && columnOffset === 0) continue;
      const nextRow = row + rowOffset;
      const nextColumn = column + columnOffset;
      if (
        nextRow >= 0 && nextRow < MINE_ROWS
        && nextColumn >= 0 && nextColumn < MINE_COLUMNS
      ) {
        neighbors.push(nextRow * MINE_COLUMNS + nextColumn);
      }
    }
  }
  return neighbors;
}

function placeMines(safeIndex) {
  const candidates = Array.from({ length: MINE_ROWS * MINE_COLUMNS }, (_, index) => index)
    .filter((index) => index !== safeIndex);
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const swap = randomInt(0, index + 1);
    [candidates[index], candidates[swap]] = [candidates[swap], candidates[index]];
  }
  for (const index of candidates.slice(0, MINE_COUNT)) minesweeper.board[index].mine = true;
  for (let index = 0; index < minesweeper.board.length; index += 1) {
    minesweeper.board[index].adjacent = mineNeighbors(index)
      .filter((neighbor) => minesweeper.board[neighbor].mine).length;
  }
  minesweeper.placed = true;
}

function revealSafeArea(startIndex) {
  const queue = [startIndex];
  while (queue.length) {
    const index = queue.shift();
    const cell = minesweeper.board[index];
    if (cell.revealed || cell.flagged || cell.mine) continue;
    cell.revealed = true;
    minesweeper.revealedSafe += 1;
    if (cell.adjacent === 0) {
      for (const neighbor of mineNeighbors(index)) {
        if (!minesweeper.board[neighbor].revealed && !minesweeper.board[neighbor].mine) {
          queue.push(neighbor);
        }
      }
    }
  }
}

function minesweeperStatus() {
  if (minesweeper.won) return 'Toutes les cases sûres sont révélées. Victoire !';
  if (minesweeper.gameOver) return 'Mèche touchée. Relancez une partie pour réessayer.';
  const flags = minesweeper.board.filter((cell) => cell.flagged).length;
  return `${MINE_COUNT - flags} mine(s) estimée(s) restante(s). Révélez une case ou marquez un drapeau.`;
}

function publicMinesweeperState() {
  if (!minesweeper) {
    return { started: false, statusText: 'Dites « lance le démineur » pour commencer.' };
  }
  const revealMines = minesweeper.gameOver;
  return {
    started: true,
    rows: MINE_ROWS,
    columns: MINE_COLUMNS,
    mineCount: MINE_COUNT,
    board: createGrid(MINE_ROWS, MINE_COLUMNS, (row, column) => {
      const cell = minesweeper.board[row * MINE_COLUMNS + column];
      return {
        revealed: cell.revealed,
        flagged: cell.flagged,
        adjacent: cell.revealed ? cell.adjacent : 0,
        mine: revealMines && cell.mine,
        exploded: minesweeper.explodedAt === row * MINE_COLUMNS + column,
      };
    }),
    gameOver: minesweeper.gameOver,
    won: minesweeper.won,
    statusText: minesweeperStatus(),
  };
}

export function minesweeperGetState() {
  return publicMinesweeperState();
}

export function minesweeperNewGame() {
  minesweeper = {
    board: createGrid(MINE_ROWS, MINE_COLUMNS, () => ({
      mine: false,
      revealed: false,
      flagged: false,
      adjacent: 0,
    })).flat(),
    placed: false,
    revealedSafe: 0,
    explodedAt: null,
    gameOver: false,
    won: false,
  };
  const state = publicMinesweeperState();
  publish('minesweeper_open', state);
  return state;
}

export function minesweeperReveal(input) {
  if (!minesweeper) throw new Error('Dites d’abord « lance le démineur ».');
  if (minesweeper.gameOver) throw new Error('La partie est terminée. Lancez une nouvelle partie.');
  const target = parseMinePosition(input);
  const cell = minesweeper.board[target.index];
  if (cell.flagged) throw new Error(`La case ${target.position} est marquée. Retirez le drapeau avant de la révéler.`);
  if (cell.revealed) throw new Error(`La case ${target.position} est déjà révélée.`);

  if (!minesweeper.placed) placeMines(target.index);
  if (cell.mine) {
    cell.revealed = true;
    minesweeper.explodedAt = target.index;
    minesweeper.gameOver = true;
  } else {
    revealSafeArea(target.index);
    minesweeper.won = minesweeper.revealedSafe === MINE_ROWS * MINE_COLUMNS - MINE_COUNT;
    minesweeper.gameOver = minesweeper.won;
  }
  const state = publicMinesweeperState();
  publish('minesweeper_update', state);
  return { position: target.position, state };
}

export function minesweeperToggleFlag(input) {
  if (!minesweeper) throw new Error('Dites d’abord « lance le démineur ».');
  if (minesweeper.gameOver) throw new Error('La partie est terminée. Lancez une nouvelle partie.');
  const target = parseMinePosition(input);
  const cell = minesweeper.board[target.index];
  if (cell.revealed) throw new Error(`La case ${target.position} est déjà révélée.`);
  cell.flagged = !cell.flagged;
  const state = publicMinesweeperState();
  publish('minesweeper_update', state);
  return { position: target.position, flagged: cell.flagged, state };
}
