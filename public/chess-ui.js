/**
 * Atlas Tactical Chess HUD Controller
 * Renders a holographic 8x8 board synced with server/chessEngine.js.
 */
(function () {
  const PIECE_GLYPHS = {
    K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
    k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
  };

  let chessState = null;

  const els = {
    globeStage: document.getElementById('globeStage'),
    chessStage: document.getElementById('chessStage'),
    checkersStage: document.getElementById('checkersStage'),
    board: document.getElementById('chessBoard'),
    status: document.getElementById('chessStatus'),
    moves: document.getElementById('chessMoves'),
  };

  function switchView(view) {
    const isChess = view === 'chess';
    els.globeStage?.classList.toggle('hidden', view !== 'globe');
    els.chessStage?.classList.toggle('hidden', !isChess);
    els.checkersStage?.classList.toggle('hidden', view !== 'checkers');
    document.getElementById('ticTacToeStage')?.classList.add('hidden');
    document.getElementById('connectFourStage')?.classList.add('hidden');
  }

  function parseFenBoard(fen) {
    const placement = (fen || '').split(' ')[0] || '8/8/8/8/8/8/8/8';
    const rows = placement.split('/');
    const grid = [];
    for (let r = 0; r < 8; r++) {
      const row = [];
      for (const ch of rows[r] || '') {
        if (/\d/.test(ch)) {
          for (let k = 0; k < Number(ch); k++) row.push(null);
        } else {
          row.push(ch);
        }
      }
      grid.push(row);
    }
    return grid;
  }

  function renderBoard(animateLastMove = false) {
    if (!els.board || !chessState) return;
    const grid = parseFenBoard(chessState.fen);
    const flipped = chessState.playerColor === 'b';
    const files = flipped ? ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'] : ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];

    els.board.innerHTML = '';

    for (let rIdx = 0; rIdx < 8; rIdx++) {
      const rankNum = ranks[rIdx];
      const fenRow = 8 - rankNum;
      for (let fIdx = 0; fIdx < 8; fIdx++) {
        const fileChar = files[fIdx];
        const fenCol = fileChar.charCodeAt(0) - 97;
        const sqName = `${fileChar}${rankNum}`;
        const piece = grid[fenRow]?.[fenCol] || null;
        const isLight = (fenRow + fenCol) % 2 === 0;

        const cell = document.createElement('div');
        cell.className = `chess-sq ${isLight ? 'light' : 'dark'}`;
        if (chessState.lastMove && (chessState.lastMove.from === sqName || chessState.lastMove.to === sqName)) {
          cell.classList.add('last-move');
        }

        if (fIdx === 0) {
          const rk = document.createElement('span');
          rk.className = 'sq-coord rank';
          rk.textContent = String(rankNum);
          cell.appendChild(rk);
        }
        if (rIdx === 7) {
          const fl = document.createElement('span');
          fl.className = 'sq-coord file';
          fl.textContent = fileChar;
          cell.appendChild(fl);
        }

        if (piece) {
          const isWhitePiece = piece === piece.toUpperCase();
          const sp = document.createElement('span');
          sp.className = `chess-piece ${isWhitePiece ? 'white' : 'black'}${animateLastMove && chessState.lastMove?.to === sqName ? ' piece-arrive' : ''}`;
          sp.textContent = PIECE_GLYPHS[piece] || piece;
          cell.appendChild(sp);
        }

        els.board.appendChild(cell);
      }
    }

    if (els.status) {
      els.status.textContent = chessState.statusText || '';
    }
    if (els.moves) {
      els.moves.textContent = chessState.recentMoves?.length
        ? `Coups : ${chessState.recentMoves.join(' · ')}`
        : 'À vous de jouer (ou dites votre coup à Atlas)';
    }
  }

  async function refreshChess() {
    try {
      const res = await fetch('/api/chess');
      const data = await res.json();
      chessState = data.state;
      renderBoard();
    } catch {
      // ignore
    }
  }

  window.AtlasChess = {
    openAndSync(newState) {
      const animateLastMove = Boolean(newState && chessState && chessState.fen !== newState.fen && newState.lastMove);
      if (newState) {
        chessState = newState;
      }
      switchView('chess');
      renderBoard(animateLastMove);
    },
    refresh: refreshChess,
  };

})();
