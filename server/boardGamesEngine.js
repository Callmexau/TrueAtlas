const TIC_TAC_TOE_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

const CONNECT_FOUR_WINDOWS = [];
for (let row = 0; row < 6; row++) {
  for (let col = 0; col < 7; col++) {
    if (col <= 3) CONNECT_FOUR_WINDOWS.push([[row, col], [row, col + 1], [row, col + 2], [row, col + 3]]);
    if (row <= 2) CONNECT_FOUR_WINDOWS.push([[row, col], [row + 1, col], [row + 2, col], [row + 3, col]]);
    if (row <= 2 && col <= 3) CONNECT_FOUR_WINDOWS.push([[row, col], [row + 1, col + 1], [row + 2, col + 2], [row + 3, col + 3]]);
    if (row >= 3 && col <= 3) CONNECT_FOUR_WINDOWS.push([[row, col], [row - 1, col + 1], [row - 2, col + 2], [row - 3, col + 3]]);
  }
}

let boardGamesNotifier = null;
let ticTacToe = null;
let connectFour = null;

export function setBoardGamesNotifier(notifier) {
  boardGamesNotifier = notifier;
}

function notify(type, state) {
  if (boardGamesNotifier) boardGamesNotifier({ type, state });
}

function getTicTacToeWinner(board) {
  for (const [a, b, c] of TIC_TAC_TOE_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  return null;
}

function findBestTicTacToeMove(board, player, depth = 0) {
  const winner = getTicTacToeWinner(board);
  if (winner === 'O') return 10 - depth;
  if (winner === 'X') return depth - 10;
  const available = board.map((mark, position) => mark ? -1 : position).filter((position) => position >= 0);
  if (!available.length) return 0;

  const scores = available.map((position) => {
    const nextBoard = [...board];
    nextBoard[position] = player;
    return {
      position,
      score: findBestTicTacToeMove(nextBoard, player === 'O' ? 'X' : 'O', depth + 1),
    };
  });
  return player === 'O'
    ? scores.reduce((best, move) => move.score > best.score ? move : best).score
    : scores.reduce((best, move) => move.score < best.score ? move : best).score;
}

function chooseTicTacToeMove(board) {
  const available = board.map((mark, position) => mark ? -1 : position).filter((position) => position >= 0);
  if (!available.length) return null;
  return available.reduce((best, position) => {
    const nextBoard = [...board];
    nextBoard[position] = 'O';
    const score = findBestTicTacToeMove(nextBoard, 'X', 1);
    return score > best.score ? { position, score } : best;
  }, { position: available[0], score: -Infinity }).position;
}

function ticTacToeStatus(state) {
  if (state.winner === 'X') return 'Vous avez gagné.';
  if (state.winner === 'O') return 'Atlas a gagné.';
  if (state.isDraw) return 'Match nul.';
  return state.turn === 'X' ? 'À vous de jouer.' : 'Atlas réfléchit.';
}

function publishTicTacToe(type = 'tic_tac_toe_update') {
  if (ticTacToe) {
    ticTacToe.statusText = ticTacToeStatus(ticTacToe);
    notify(type, ticTacToeGetState());
  }
}

export function ticTacToeGetState() {
  if (!ticTacToe) return { started: false, statusText: 'Dites « lance une partie de morpion » pour commencer.' };
  return { ...ticTacToe, board: [...ticTacToe.board] };
}

export function ticTacToeNewGame() {
  ticTacToe = {
    started: true,
    board: Array(9).fill(null),
    turn: 'X',
    winner: null,
    isDraw: false,
    lastMove: null,
    statusText: '',
    history: [],
  };
  publishTicTacToe('tic_tac_toe_open');
  return ticTacToeGetState();
}

export function ticTacToePlayMove(input) {
  if (!ticTacToe?.started) throw new Error('Dites d’abord « lance une partie de morpion ».');
  if (ticTacToe.winner || ticTacToe.isDraw) throw new Error('La partie est terminée. Lancez une nouvelle partie.');
  const position = Number(String(input).match(/\d+/)?.[0]);
  if (!Number.isInteger(position) || position < 1 || position > 9) {
    throw new Error('Indiquez une case du morpion entre 1 et 9.');
  }
  const index = position - 1;
  if (ticTacToe.board[index]) throw new Error(`La case ${position} est déjà occupée.`);

  ticTacToe.board[index] = 'X';
  ticTacToe.lastMove = { player: 'X', position };
  ticTacToe.history.push({ player: 'X', position });
  ticTacToe.winner = getTicTacToeWinner(ticTacToe.board);
  ticTacToe.isDraw = !ticTacToe.winner && ticTacToe.board.every(Boolean);
  if (!ticTacToe.winner && !ticTacToe.isDraw) {
    const atlasPosition = chooseTicTacToeMove(ticTacToe.board);
    ticTacToe.board[atlasPosition] = 'O';
    ticTacToe.lastMove = { player: 'O', position: atlasPosition + 1 };
    ticTacToe.history.push({ player: 'O', position: atlasPosition + 1 });
    ticTacToe.winner = getTicTacToeWinner(ticTacToe.board);
    ticTacToe.isDraw = !ticTacToe.winner && ticTacToe.board.every(Boolean);
  }
  ticTacToe.turn = ticTacToe.winner || ticTacToe.isDraw ? null : 'X';
  publishTicTacToe();
  return {
    userMove: position,
    atlasMove: ticTacToe.lastMove?.player === 'O' ? ticTacToe.lastMove.position : null,
    state: ticTacToeGetState(),
  };
}

function connectFourWinner(board, player) {
  return CONNECT_FOUR_WINDOWS.some((window) => window.every(([row, col]) => board[row][col] === player));
}

function dropConnectFourPiece(board, column, player) {
  for (let row = 5; row >= 0; row--) {
    if (!board[row][column]) {
      board[row][column] = player;
      return row;
    }
  }
  return -1;
}

function winningConnectFourColumn(board, player) {
  for (const column of [3, 2, 4, 1, 5, 0, 6]) {
    const nextBoard = board.map((row) => [...row]);
    if (dropConnectFourPiece(nextBoard, column, player) >= 0 && connectFourWinner(nextBoard, player)) {
      return column;
    }
  }
  return null;
}

function chooseConnectFourMove(board) {
  const win = winningConnectFourColumn(board, 'Y');
  if (win != null) return win;
  const block = winningConnectFourColumn(board, 'R');
  if (block != null) return block;
  return [3, 2, 4, 1, 5, 0, 6].find((column) => !board[0][column]) ?? null;
}

function connectFourStatus(state) {
  if (state.winner === 'R') return 'Vous avez gagné.';
  if (state.winner === 'Y') return 'Atlas a gagné.';
  if (state.isDraw) return 'Match nul.';
  return state.turn === 'R' ? 'À vous de jouer. Dites une colonne de 1 à 7.' : 'Atlas réfléchit.';
}

function publishConnectFour(type = 'connect_four_update') {
  if (connectFour) {
    connectFour.statusText = connectFourStatus(connectFour);
    notify(type, connectFourGetState());
  }
}

export function connectFourGetState() {
  if (!connectFour) return { started: false, statusText: 'Dites « lance une partie de puissance 4 » pour commencer.' };
  return { ...connectFour, board: connectFour.board.map((row) => [...row]) };
}

export function connectFourNewGame() {
  connectFour = {
    started: true,
    board: Array.from({ length: 6 }, () => Array(7).fill(null)),
    turn: 'R',
    winner: null,
    isDraw: false,
    lastMove: null,
    statusText: '',
    history: [],
  };
  publishConnectFour('connect_four_open');
  return connectFourGetState();
}

export function connectFourPlayMove(input) {
  if (!connectFour?.started) throw new Error('Dites d’abord « lance une partie de puissance 4 ».');
  if (connectFour.winner || connectFour.isDraw) throw new Error('La partie est terminée. Lancez une nouvelle partie.');
  const column = Number(String(input).match(/\d+/)?.[0]) - 1;
  if (!Number.isInteger(column) || column < 0 || column > 6) {
    throw new Error('Indiquez une colonne du puissance 4 entre 1 et 7.');
  }
  const userRow = dropConnectFourPiece(connectFour.board, column, 'R');
  if (userRow < 0) throw new Error(`La colonne ${column + 1} est pleine.`);
  connectFour.lastMove = { player: 'R', column: column + 1, row: userRow };
  connectFour.history.push({ player: 'R', column: column + 1 });
  connectFour.winner = connectFourWinner(connectFour.board, 'R') ? 'R' : null;
  connectFour.isDraw = !connectFour.winner && connectFour.board[0].every(Boolean);

  let atlasMove = null;
  if (!connectFour.winner && !connectFour.isDraw) {
    const atlasColumn = chooseConnectFourMove(connectFour.board);
    if (atlasColumn != null) {
      const atlasRow = dropConnectFourPiece(connectFour.board, atlasColumn, 'Y');
      atlasMove = { column: atlasColumn + 1, row: atlasRow };
      connectFour.lastMove = { player: 'Y', ...atlasMove };
      connectFour.history.push({ player: 'Y', column: atlasColumn + 1 });
      connectFour.winner = connectFourWinner(connectFour.board, 'Y') ? 'Y' : null;
      connectFour.isDraw = !connectFour.winner && connectFour.board[0].every(Boolean);
    }
  }
  connectFour.turn = connectFour.winner || connectFour.isDraw ? null : 'R';
  publishConnectFour();
  return { userMove: column + 1, atlasMove, state: connectFourGetState() };
}
