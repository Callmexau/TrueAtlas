(function () {
  let ticState = null;
  let connectState = null;

  const ticEls = {
    stage: document.getElementById('ticTacToeStage'),
    board: document.getElementById('ticTacToeBoard'),
    status: document.getElementById('ticTacToeStatus'),
    newGame: document.getElementById('ticTacToeNew'),
  };
  const connectEls = {
    stage: document.getElementById('connectFourStage'),
    board: document.getElementById('connectFourBoard'),
    status: document.getElementById('connectFourStatus'),
    newGame: document.getElementById('connectFourNew'),
  };
  const battleEls = {
    stage: document.getElementById('battleshipStage'),
    playerBoard: document.getElementById('battleshipPlayerBoard'),
    opponentBoard: document.getElementById('battleshipOpponentBoard'),
    status: document.getElementById('battleshipStatus'),
    newGame: document.getElementById('battleshipNew'),
  };
  const mineEls = {
    stage: document.getElementById('minesweeperStage'),
    board: document.getElementById('minesweeperBoard'),
    status: document.getElementById('minesweeperStatus'),
    flagMode: document.getElementById('minesweeperFlagMode'),
    newGame: document.getElementById('minesweeperNew'),
  };
  let battleState = null;
  let minesweeperState = null;
  let flagMode = false;

  function hideStages() {
    document.getElementById('globeStage')?.classList.toggle('hidden', true);
    document.getElementById('chessStage')?.classList.add('hidden');
    document.getElementById('checkersStage')?.classList.add('hidden');
    ticEls.stage?.classList.add('hidden');
    connectEls.stage?.classList.add('hidden');
    battleEls.stage?.classList.add('hidden');
    mineEls.stage?.classList.add('hidden');
    document.getElementById('ambienceStage')?.classList.add('hidden');
    document.getElementById('mediaStage')?.classList.add('hidden');
    document.body.classList.remove('ambience-active');
  }

  function renderTicTacToe(previousBoard = null) {
    if (!ticEls.board || !ticState) return;
    ticEls.board.innerHTML = '';
    ticState.board.forEach((mark, index) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `tic-cell ${mark ? `mark-${mark.toLowerCase()}` : ''}`;
      if (mark) {
        const glyph = document.createElement('span');
        glyph.className = 'tic-mark';
        glyph.textContent = mark === 'X' ? '×' : '○';
        if (previousBoard && !previousBoard[index]) {
          glyph.classList.add('mark-enter');
          glyph.style.setProperty('--mark-delay', mark === 'O' ? '450ms' : '0ms');
        }
        cell.appendChild(glyph);
      }
      cell.setAttribute('aria-label', `Case ${index + 1}${mark ? ` occupée par ${mark}` : ''}`);
      cell.disabled = Boolean(mark) || Boolean(ticState.winner) || ticState.isDraw;
      cell.addEventListener('click', () => playTicTacToe(index + 1));
      ticEls.board.appendChild(cell);
    });
    ticEls.status.textContent = ticState.statusText || 'Morpion';
  }

  function renderConnectFour(previousBoard = null) {
    if (!connectEls.board || !connectState) return;
    connectEls.board.innerHTML = '';
    connectState.board.forEach((row, rowIndex) => {
      row.forEach((piece, columnIndex) => {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = `connect-cell ${piece === 'R' ? 'red' : piece === 'Y' ? 'yellow' : ''}`;
        if (piece && previousBoard && !previousBoard[rowIndex]?.[columnIndex]) {
          cell.classList.add('piece-drop');
          cell.style.setProperty('--drop-distance', `${connectEls.board.clientHeight}px`);
          cell.style.setProperty('--drop-delay', piece === 'Y' ? '450ms' : '0ms');
        }
        cell.setAttribute('aria-label', `Colonne ${columnIndex + 1}, ligne ${rowIndex + 1}${piece ? ' occupée' : ''}`);
        cell.disabled = Boolean(connectState.winner) || connectState.isDraw;
        cell.addEventListener('click', () => playConnectFour(columnIndex + 1));
        connectEls.board.appendChild(cell);
      });
    });
    connectEls.status.textContent = connectState.statusText || 'Puissance 4';
  }

  async function playTicTacToe(position) {
    const previousBoard = ticState?.board;
    try {
      const response = await fetch('/api/tic-tac-toe/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      ticState = data.state;
      renderTicTacToe(previousBoard);
    } catch (error) {
      ticEls.status.textContent = error.message;
    }
  }

  async function playConnectFour(column) {
    const previousBoard = connectState?.board;
    try {
      const response = await fetch('/api/connect-four/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ column }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      connectState = data.state;
      renderConnectFour(previousBoard);
    } catch (error) {
      connectEls.status.textContent = error.message;
    }
  }

  async function openTicTacToe(start = false) {
    const previousBoard = start ? null : ticState?.board;
    try {
      const response = await fetch(start ? '/api/tic-tac-toe/new' : '/api/tic-tac-toe', { method: start ? 'POST' : 'GET' });
      const data = await response.json();
      const nextState = start ? data : data.state;
      const boardUnchanged = Boolean(!start && previousBoard &&
        nextState.board.every((mark, index) => mark === previousBoard[index]));
      ticState = nextState;
      hideStages();
      ticEls.stage.classList.remove('hidden');
      if (boardUnchanged) {
        ticEls.status.textContent = ticState.statusText || 'Morpion';
      } else {
        renderTicTacToe(previousBoard);
      }
    } catch (error) {
      ticEls.status.textContent = error.message;
    }
  }

  async function openConnectFour(start = false) {
    const previousBoard = start ? null : connectState?.board;
    try {
      const response = await fetch(start ? '/api/connect-four/new' : '/api/connect-four', { method: start ? 'POST' : 'GET' });
      const data = await response.json();
      const nextState = start ? data : data.state;
      const boardUnchanged = Boolean(!start && previousBoard &&
        nextState.board.every((row, rowIndex) =>
          row.every((piece, columnIndex) => piece === previousBoard[rowIndex]?.[columnIndex])));
      connectState = nextState;
      hideStages();
      connectEls.stage.classList.remove('hidden');
      if (boardUnchanged) {
        connectEls.status.textContent = connectState.statusText || 'Puissance 4';
      } else {
        renderConnectFour(previousBoard);
      }
    } catch (error) {
      connectEls.status.textContent = error.message;
    }
  }

  function renderBattleship(previousState = null) {
    if (!battleState || !battleEls.playerBoard || !battleEls.opponentBoard) return;
    if (!battleState.started || !battleState.playerBoard || !battleState.opponentBoard) {
      if (battleEls.status) battleEls.status.textContent = battleState.statusText || 'Aucune partie.';
      return;
    }
    const renderBoard = (element, board, isOpponent) => {
      element.innerHTML = '';
      const corner = document.createElement('span');
      corner.className = 'battle-coordinate';
      element.appendChild(corner);
      for (let column = 0; column < battleState.size; column += 1) {
        const label = document.createElement('span');
        label.className = 'battle-coordinate';
        label.textContent = String.fromCharCode(65 + column);
        element.appendChild(label);
      }
      board.forEach((row, rowIndex) => {
        const label = document.createElement('span');
        label.className = 'battle-coordinate row-label';
        label.textContent = String(rowIndex + 1);
        element.appendChild(label);
        row.forEach((cell, columnIndex) => {
          const button = document.createElement('button');
          const position = `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}`;
          button.type = 'button';
          button.className = 'battle-cell';
          if (!isOpponent && cell.ship) button.classList.add('ship');
          if (cell.shot) button.classList.add(cell.hit ? 'hit' : 'miss');
          const wasShot = isOpponent
            ? previousState?.opponentBoard?.[rowIndex]?.[columnIndex]?.shot
            : previousState?.playerBoard?.[rowIndex]?.[columnIndex]?.shot;
          if (cell.shot && !wasShot) button.classList.add(cell.hit ? 'battle-hit' : 'battle-splash');
          button.setAttribute('aria-label', isOpponent
            ? `${position}${cell.shot ? cell.hit ? ', touché' : ', manqué' : ', tirer'}`
            : `${position}${cell.ship ? ', navire' : ''}${cell.shot ? cell.hit ? ', touché' : ', manqué' : ''}`);
          button.disabled = !isOpponent || cell.shot || battleState.gameOver;
          if (isOpponent && !button.disabled) {
            button.addEventListener('click', () => playBattleship(position));
          }
          element.appendChild(button);
        });
      });
    };
    renderBoard(battleEls.playerBoard, battleState.playerBoard, false);
    renderBoard(battleEls.opponentBoard, battleState.opponentBoard, true);
    battleEls.status.textContent = battleState.statusText || 'Bataille navale';
  }

  function renderMinesweeper(previousBoard = null) {
    if (!minesweeperState || !mineEls.board) return;
    if (!minesweeperState.started || !Array.isArray(minesweeperState.board)) {
      if (mineEls.status) mineEls.status.textContent = minesweeperState.statusText || 'Aucune partie.';
      return;
    }
    mineEls.board.innerHTML = '';
    minesweeperState.board.forEach((row, rowIndex) => {
      row.forEach((cell, columnIndex) => {
        const position = `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}`;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'mine-cell';
        button.setAttribute('aria-label', `${position}${cell.flagged ? ', drapeau' : ''}${cell.revealed ? cell.mine ? ', mine' : cell.adjacent ? `, ${cell.adjacent} mines voisines` : ', vide' : ', cachée'}`);
        if (cell.revealed) {
          button.classList.add('revealed');
          if (cell.mine) button.classList.add('mine');
          else if (cell.adjacent) button.classList.add(`number-${cell.adjacent}`);
          if (previousBoard && !previousBoard[rowIndex]?.[columnIndex]?.revealed) {
            button.classList.add('mine-reveal');
          }
          button.textContent = cell.mine ? '✹' : cell.adjacent ? String(cell.adjacent) : '';
        } else if (cell.flagged) {
          button.classList.add('flagged');
          button.textContent = '⚑';
        }
        button.disabled = minesweeperState.gameOver || cell.revealed;
        const toggleFlag = (event) => {
          event.preventDefault();
          void flagMine(position);
        };
        button.addEventListener('contextmenu', toggleFlag);
        button.addEventListener('click', () => {
          if (flagMode) void flagMine(position);
          else void revealMine(position);
        });
        mineEls.board.appendChild(button);
      });
    });
    mineEls.status.textContent = minesweeperState.statusText || 'Démineur';
    mineEls.flagMode?.setAttribute('aria-pressed', String(flagMode));
    if (mineEls.flagMode) mineEls.flagMode.textContent = `MODE DRAPEAU : ${flagMode ? 'OUI' : 'NON'}`;
  }

  async function playBattleship(position) {
    const previousState = battleState;
    try {
      const response = await fetch('/api/battleship/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      battleState = data.state;
      renderBattleship(previousState);
    } catch (error) {
      if (battleEls.status) battleEls.status.textContent = error.message;
    }
  }

  async function openBattleship(start = false) {
    const previousState = start ? null : battleState;
    try {
      const response = await fetch(start ? '/api/battleship/new' : '/api/battleship', {
        method: start ? 'POST' : 'GET',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      battleState = start ? data : data.state;
      hideStages();
      battleEls.stage?.classList.remove('hidden');
      renderBattleship(previousState);
    } catch (error) {
      if (battleEls.status) battleEls.status.textContent = error.message;
    }
  }

  async function changeMine(position, action) {
    const previousBoard = minesweeperState?.board;
    try {
      const response = await fetch(`/api/minesweeper/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      minesweeperState = data.state;
      renderMinesweeper(previousBoard);
    } catch (error) {
      if (mineEls.status) mineEls.status.textContent = error.message;
    }
  }

  function revealMine(position) {
    return changeMine(position, 'reveal');
  }

  function flagMine(position) {
    return changeMine(position, 'flag');
  }

  async function openMinesweeper(start = false) {
    const previousBoard = start ? null : minesweeperState?.board;
    try {
      const response = await fetch(start ? '/api/minesweeper/new' : '/api/minesweeper', {
        method: start ? 'POST' : 'GET',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      minesweeperState = start ? data : data.state;
      hideStages();
      mineEls.stage?.classList.remove('hidden');
      renderMinesweeper(previousBoard);
    } catch (error) {
      if (mineEls.status) mineEls.status.textContent = error.message;
    }
  }

  ticEls.newGame?.addEventListener('click', () => openTicTacToe(true));
  connectEls.newGame?.addEventListener('click', () => openConnectFour(true));
  battleEls.newGame?.addEventListener('click', () => openBattleship(true));
  mineEls.newGame?.addEventListener('click', () => openMinesweeper(true));
  mineEls.flagMode?.addEventListener('click', () => {
    flagMode = !flagMode;
    renderMinesweeper();
  });

  window.AtlasBoardGames = {
    openTicTacToe,
    openConnectFour,
    openBattleship,
    openMinesweeper,
  };
})();
