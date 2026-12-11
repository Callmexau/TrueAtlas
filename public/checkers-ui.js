(function () {
  let gameState = null;

  const els = {
    globeStage: document.getElementById('globeStage'),
    chessStage: document.getElementById('chessStage'),
    stage: document.getElementById('checkersStage'),
    board: document.getElementById('checkersBoard'),
    status: document.getElementById('checkersStatus'),
    moves: document.getElementById('checkersMoves'),
  };

  function switchView(view) {
    const isCheckers = view === 'checkers';
    els.globeStage?.classList.toggle('hidden', view !== 'globe');
    els.chessStage?.classList.toggle('hidden', view !== 'chess');
    els.stage?.classList.toggle('hidden', !isCheckers);
    document.getElementById('ticTacToeStage')?.classList.add('hidden');
    document.getElementById('connectFourStage')?.classList.add('hidden');
  }

  function getSquareNumber(row, col) {
    return row * 5 + Math.floor(col / 2) + 1;
  }

  function renderBoard(animateLastMove = false) {
    if (!els.board || !gameState) return;
    const flipped = gameState.playerColor === 'b';
    const lastSquares = new Set(gameState.lastMove?.path || []);
    const destination = gameState.lastMove?.path?.at(-1);
    els.board.innerHTML = '';

    for (let displayRow = 0; displayRow < 10; displayRow++) {
      for (let displayCol = 0; displayCol < 10; displayCol++) {
        const row = flipped ? 9 - displayRow : displayRow;
        const col = flipped ? 9 - displayCol : displayCol;
        const square = `${String.fromCharCode(97 + col)}${10 - row}`;
        const piece = gameState.board[row][col];
        const cell = document.createElement('div');
        cell.className = `checkers-square ${(row + col) % 2 ? 'dark' : 'light'}`;
        cell.setAttribute('aria-label', `${square}${piece ? `, ${piece.color === 'w' ? 'pion blanc' : 'pion noir'}${piece.king ? ' dame' : ''}` : ''}`);
        if (lastSquares.has(square)) cell.classList.add('last-move');

        if ((row + col) % 2 === 1) {
          const number = document.createElement('span');
          number.className = 'checkers-number';
          number.textContent = String(getSquareNumber(row, col));
          cell.appendChild(number);
        }

        if (piece) {
          const disc = document.createElement('span');
          disc.className = `checker-piece ${piece.color === 'w' ? 'white' : 'black'}${piece.king ? ' king' : ''}${animateLastMove && square === destination ? ' piece-arrive' : ''}`;
          disc.textContent = piece.king ? '♛' : '';
          cell.appendChild(disc);
        }
        els.board.appendChild(cell);
      }
    }

    if (els.status) els.status.textContent = gameState.statusText;
    if (els.moves) {
      els.moves.textContent = gameState.recentMoves.length
        ? `Coups : ${gameState.recentMoves.join(' · ')}`
        : 'Dames internationales — prises obligatoires, prise maximale et dames volantes.';
    }
  }

  async function refresh() {
    try {
      const response = await fetch('/api/checkers');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Impossible de charger le plateau.');
      gameState = data.state;
      renderBoard();
    } catch (error) {
      if (els.status) els.status.textContent = error.message;
    }
  }

  window.AtlasCheckers = {
    openAndSync(state) {
      const previousBoard = gameState ? JSON.stringify(gameState.board) : null;
      if (state) gameState = state;
      const animateLastMove = Boolean(previousBoard && state && previousBoard !== JSON.stringify(state.board) && state.lastMove?.path?.length);
      switchView('checkers');
      renderBoard(animateLastMove);
    },
    refresh,
  };

})();
