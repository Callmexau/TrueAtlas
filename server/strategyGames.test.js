import test from 'node:test';
import assert from 'node:assert/strict';
import {
  battleshipGetState,
  battleshipNewGame,
  battleshipPlayMove,
  minesweeperGetState,
  minesweeperNewGame,
  minesweeperReveal,
  minesweeperToggleFlag,
} from './strategyGames.js';

test('Minesweeper places mines only after the first safe reveal', () => {
  const initial = minesweeperNewGame();
  assert.equal(initial.started, true);
  assert.equal(initial.board.flat().some((cell) => cell.revealed || cell.mine), false);

  const result = minesweeperReveal('A1');
  assert.equal(result.state.board[0][0].revealed, true);
  assert.equal(result.state.board[0][0].mine, false);
});

test('Minesweeper toggles flags, rejects invalid coordinates, and hides unrevealed mines', () => {
  minesweeperNewGame();
  minesweeperReveal('A1');
  let state = minesweeperGetState();
  const hidden = state.board.flatMap((row, rowIndex) =>
    row.map((cell, columnIndex) => ({ cell, rowIndex, columnIndex }))
  ).find(({ cell }) => !cell.revealed);
  assert.ok(hidden);

  const position = `${String.fromCharCode(65 + hidden.columnIndex)}${hidden.rowIndex + 1}`;
  const flagged = minesweeperToggleFlag(position);
  assert.equal(flagged.flagged, true);
  assert.equal(flagged.state.board[hidden.rowIndex][hidden.columnIndex].flagged, true);
  assert.equal(flagged.state.board.flat().some((cell) => cell.mine), false);
  assert.throws(() => minesweeperReveal('J9'), /coordonnée de A1 à I9/);
});

test('Battleship hides the opponent fleet and resolves one shot per turn', () => {
  const initial = battleshipNewGame();
  assert.equal(initial.started, true);
  assert.equal(initial.playerBoard.flat().filter((cell) => cell.ship).length, 17);
  assert.equal(initial.opponentBoard.flat().some((cell) => Object.hasOwn(cell, 'ship')), false);
  assert.throws(() => battleshipPlayMove('Z9'), /coordonnée de A1 à J10/);

  const result = battleshipPlayMove('A1');
  assert.equal(result.playerShot.position, 'A1');
  assert.equal(result.state.opponentBoard.flat().filter((cell) => cell.shot).length, 1);
  assert.equal(result.state.playerBoard.flat().filter((cell) => cell.shot).length, 1);
  assert.throws(() => battleshipPlayMove('A1'), /déjà été jouée/);
});

test('Battleship eventually ends without exposing unplayed opponent ships', () => {
  battleshipNewGame();
  let state = battleshipGetState();
  for (let row = 1; row <= 10 && !state.gameOver; row += 1) {
    for (let column = 0; column < 10 && !state.gameOver; column += 1) {
      const position = `${String.fromCharCode(65 + column)}${row}`;
      state = battleshipPlayMove(position).state;
    }
  }
  assert.equal(state.gameOver, true);
  assert.equal(state.opponentBoard.flat().some((cell) => Object.hasOwn(cell, 'ship')), false);
});
