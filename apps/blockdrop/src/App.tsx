/**
 * BlockDrop for Vega OS.
 *
 * Classic falling-block puzzle built in pure React Native for the Fire TV
 * remote. 7-bag piece generator, wall-kick rotation, ghost landing preview,
 * hold slot, next piece preview, levels, and scoring. Works 100% offline.
 *
 * Remote controls:
 *   Left / Right  Move piece
 *   Up            Rotate clockwise
 *   Down          Soft drop (+1 pt)
 *   OK            Hard drop (+2 pts per row) / Restart on Game Over
 *   Play/Pause    Hold / swap piece
 *   Menu          Pause / Resume
 *   Back          Exit to launcher
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {BackHandler, StyleSheet, Text, View} from 'react-native';
import {
  useHideSplashScreenCallback,
  usePreventHideSplashScreen,
  useTVEventHandler,
  type HWEvent,
} from '@amazon-devices/react-native-kepler';

const COLS = 10;
const ROWS = 20;
const CELL = 34;

type PieceKey = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';
type CellColor = string | null;

const COLORS: Record<PieceKey, string> = {
  I: '#38bdf8',
  O: '#facc15',
  T: '#c084fc',
  S: '#4ade80',
  Z: '#f87171',
  J: '#60a5fa',
  L: '#fb923c',
};

const SHAPES: Record<PieceKey, number[][]> = {
  I: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  O: [
    [1, 1],
    [1, 1],
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0],
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0],
  ],
  J: [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0],
  ],
};

const ALL_KEYS: PieceKey[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

type ActivePiece = {
  key: PieceKey;
  matrix: number[][];
  x: number;
  y: number;
};

type GameState = {
  board: CellColor[][];
  active: ActivePiece;
  nextKey: PieceKey;
  holdKey: PieceKey | null;
  holdUsed: boolean;
  bag: PieceKey[];
  score: number;
  bestScore: number;
  lines: number;
  level: number;
  paused: boolean;
  gameOver: boolean;
  status: string;
};

const createEmptyBoard = (): CellColor[][] =>
  Array.from({length: ROWS}, () => Array<CellColor>(COLS).fill(null));

const shuffleBag = (): PieceKey[] => {
  const arr = [...ALL_KEYS];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

const spawnPiece = (key: PieceKey): ActivePiece => {
  const matrix = SHAPES[key].map(r => [...r]);
  return {
    key,
    matrix,
    x: Math.floor((COLS - matrix[0].length) / 2),
    y: 0,
  };
};

const rotateCW = (matrix: number[][]): number[][] => {
  const n = matrix.length;
  const out = Array.from({length: n}, () => Array(n).fill(0));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      out[c][n - 1 - r] = matrix[r][c];
    }
  }
  return out;
};

const collides = (
  board: CellColor[][],
  matrix: number[][],
  px: number,
  py: number,
): boolean => {
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix[r].length; c++) {
      if (!matrix[r][c]) continue;
      const nx = px + c;
      const ny = py + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx] !== null) return true;
    }
  }
  return false;
};

const ghostY = (board: CellColor[][], piece: ActivePiece): number => {
  let y = piece.y;
  while (!collides(board, piece.matrix, piece.x, y + 1)) {
    y++;
  }
  return y;
};

const makeInitialState = (bestScore = 0): GameState => {
  const bag = shuffleBag();
  const first = bag.pop()!;
  const nextKey = bag.pop()!;
  return {
    board: createEmptyBoard(),
    active: spawnPiece(first),
    nextKey,
    holdKey: null,
    holdUsed: false,
    bag,
    score: 0,
    bestScore,
    lines: 0,
    level: 1,
    paused: false,
    gameOver: false,
    status: 'D-pad move/rotate  |  OK hard drop',
  };
};

const pullFromBag = (
  bag: PieceKey[],
): {key: PieceKey; rest: PieceKey[]} => {
  const nextBag = bag.length > 0 ? [...bag] : shuffleBag();
  const key = nextBag.pop()!;
  return {key, rest: nextBag};
};

const lockAndSpawn = (st: GameState, bonusScore = 0): GameState => {
  const nextBoard = st.board.map(row => [...row]);
  const color = COLORS[st.active.key];
  for (let r = 0; r < st.active.matrix.length; r++) {
    for (let c = 0; c < st.active.matrix[r].length; c++) {
      if (!st.active.matrix[r][c]) continue;
      const by = st.active.y + r;
      const bx = st.active.x + c;
      if (by >= 0 && by < ROWS && bx >= 0 && bx < COLS) {
        nextBoard[by][bx] = color;
      }
    }
  }

  let cleared = 0;
  const kept: CellColor[][] = [];
  for (let r = 0; r < ROWS; r++) {
    if (nextBoard[r].every(cell => cell !== null)) {
      cleared++;
    } else {
      kept.push(nextBoard[r]);
    }
  }
  while (kept.length < ROWS) {
    kept.unshift(Array<CellColor>(COLS).fill(null));
  }

  const linePts = [0, 100, 300, 500, 800][cleared] || 0;
  const totalLines = st.lines + cleared;
  const nextLevel = Math.floor(totalLines / 10) + 1;
  const nextScore = st.score + bonusScore + linePts * st.level;
  const nextBest = Math.max(st.bestScore, nextScore);

  const spawned = spawnPiece(st.nextKey);
  const {key: upcoming, rest} = pullFromBag(st.bag);
  const dead = collides(kept, spawned.matrix, spawned.x, spawned.y);

  let status = st.status;
  if (dead) status = 'Game Over - Press OK to play again';
  else if (cleared === 4) status = `QUAD CLEAR! +${linePts * st.level}`;
  else if (cleared > 0) status = `${cleared} line${cleared > 1 ? 's' : ''} cleared!`;

  return {
    ...st,
    board: kept,
    active: spawned,
    nextKey: upcoming,
    bag: rest,
    holdUsed: false,
    score: nextScore,
    bestScore: nextBest,
    lines: totalLines,
    level: nextLevel,
    gameOver: dead,
    status,
  };
};

const MiniPiece = ({pieceKey}: {pieceKey: PieceKey | null}) => {
  if (!pieceKey) {
    return (
      <View style={styles.miniEmpty}>
        <Text style={styles.miniEmptyText}>-</Text>
      </View>
    );
  }
  const shape = SHAPES[pieceKey];
  const color = COLORS[pieceKey];
  return (
    <View style={styles.miniGrid}>
      {shape.map((row, r) => (
        <View key={r} style={styles.miniRow}>
          {row.map((val, c) => (
            <View
              key={c}
              style={[
                styles.miniCell,
                val ? {backgroundColor: color, borderColor: 'rgba(255,255,255,0.3)'} : null,
              ]}
            />
          ))}
        </View>
      ))}
    </View>
  );
};

export const App = () => {
  usePreventHideSplashScreen();
  const hideSplashScreenCallback = useHideSplashScreenCallback();

  const [game, setGame] = useState<GameState>(() => makeInitialState(0));
  const gameRef = useRef(game);
  gameRef.current = game;

  const dropIntervalMs = Math.max(110, 760 - (game.level - 1) * 65);

  useEffect(() => {
    if (game.paused || game.gameOver) return;
    const id = setInterval(() => {
      setGame(st => {
        if (st.paused || st.gameOver) return st;
        if (!collides(st.board, st.active.matrix, st.active.x, st.active.y + 1)) {
          return {...st, active: {...st.active, y: st.active.y + 1}};
        }
        return lockAndSpawn(st, 0);
      });
    }, dropIntervalMs);
    return () => clearInterval(id);
  }, [dropIntervalMs, game.paused, game.gameOver]);

  const moveHorizontal = useCallback((dx: number) => {
    setGame(st => {
      if (st.paused || st.gameOver) return st;
      if (collides(st.board, st.active.matrix, st.active.x + dx, st.active.y)) {
        return st;
      }
      return {...st, active: {...st.active, x: st.active.x + dx}};
    });
  }, []);

  const rotate = useCallback(() => {
    setGame(st => {
      if (st.paused || st.gameOver) return st;
      const rotated = rotateCW(st.active.matrix);
      const kicks = [0, -1, 1, -2, 2];
      for (const kx of kicks) {
        if (!collides(st.board, rotated, st.active.x + kx, st.active.y)) {
          return {
            ...st,
            active: {...st.active, matrix: rotated, x: st.active.x + kx},
          };
        }
      }
      return st;
    });
  }, []);

  const softDrop = useCallback(() => {
    setGame(st => {
      if (st.paused || st.gameOver) return st;
      if (!collides(st.board, st.active.matrix, st.active.x, st.active.y + 1)) {
        const nextScore = st.score + 1;
        return {
          ...st,
          active: {...st.active, y: st.active.y + 1},
          score: nextScore,
          bestScore: Math.max(st.bestScore, nextScore),
        };
      }
      return lockAndSpawn(st, 0);
    });
  }, []);

  const hardDrop = useCallback(() => {
    setGame(st => {
      if (st.gameOver) {
        return makeInitialState(st.bestScore);
      }
      if (st.paused) {
        return {...st, paused: false, status: 'Resumed'};
      }
      const gy = ghostY(st.board, st.active);
      const dist = Math.max(0, gy - st.active.y);
      const dropped = {...st, active: {...st.active, y: gy}};
      return lockAndSpawn(dropped, dist * 2);
    });
  }, []);

  const holdPiece = useCallback(() => {
    setGame(st => {
      if (st.paused || st.gameOver || st.holdUsed) return st;
      const currentKey = st.active.key;
      if (st.holdKey) {
        const swapped = spawnPiece(st.holdKey);
        if (collides(st.board, swapped.matrix, swapped.x, swapped.y)) return st;
        return {
          ...st,
          active: swapped,
          holdKey: currentKey,
          holdUsed: true,
          status: `Swapped to ${st.holdKey}`,
        };
      }
      const spawned = spawnPiece(st.nextKey);
      const {key: upcoming, rest} = pullFromBag(st.bag);
      return {
        ...st,
        active: spawned,
        nextKey: upcoming,
        bag: rest,
        holdKey: currentKey,
        holdUsed: true,
        status: `Held ${currentKey}`,
      };
    });
  }, []);

  const togglePause = useCallback(() => {
    setGame(st => {
      if (st.gameOver) return makeInitialState(st.bestScore);
      const nextPaused = !st.paused;
      return {
        ...st,
        paused: nextPaused,
        status: nextPaused ? 'Paused - Press Menu or OK to resume' : 'Resumed',
      };
    });
  }, []);

  useTVEventHandler(
    useCallback(
      (event: HWEvent) => {
        if (event.eventKeyAction !== 0) return;
        const type = event.eventType;
        if (type === 'dpadLeft') moveHorizontal(-1);
        else if (type === 'dpadRight') moveHorizontal(1);
        else if (type === 'dpadUp') rotate();
        else if (type === 'dpadDown') softDrop();
        else if (type === 'select') hardDrop();
        else if (type === 'playPause' || type === 'playpause' || type === 'rewind') holdPiece();
        else if (type === 'menu') togglePause();
      },
      [moveHorizontal, rotate, softDrop, hardDrop, holdPiece, togglePause],
    ),
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => false);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    hideSplashScreenCallback();
  }, [hideSplashScreenCallback]);

  const renderedGrid = useMemo(() => {
    const grid: Array<Array<{color: string | null; ghost: boolean}>> =
      game.board.map(row => row.map(color => ({color, ghost: false})));

    if (!game.gameOver) {
      const gy = ghostY(game.board, game.active);
      const pieceColor = COLORS[game.active.key];
      for (let r = 0; r < game.active.matrix.length; r++) {
        for (let c = 0; c < game.active.matrix[r].length; c++) {
          if (!game.active.matrix[r][c]) continue;
          const by = gy + r;
          const bx = game.active.x + c;
          if (by >= 0 && by < ROWS && bx >= 0 && bx < COLS && !grid[by][bx].color) {
            grid[by][bx] = {color: pieceColor, ghost: true};
          }
        }
      }
      for (let r = 0; r < game.active.matrix.length; r++) {
        for (let c = 0; c < game.active.matrix[r].length; c++) {
          if (!game.active.matrix[r][c]) continue;
          const by = game.active.y + r;
          const bx = game.active.x + c;
          if (by >= 0 && by < ROWS && bx >= 0 && bx < COLS) {
            grid[by][bx] = {color: pieceColor, ghost: false};
          }
        }
      }
    }
    return grid;
  }, [game.board, game.active, game.gameOver]);

  return (
    <View style={styles.container}>
      <View style={styles.leftPanel}>
        <Text style={styles.kicker}>ARCADE PUZZLE</Text>
        <Text style={styles.title}>BlockDrop</Text>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>HOLD (PLAY/PAUSE)</Text>
          <MiniPiece pieceKey={game.holdKey} />
        </View>

        <View style={styles.controlsCard}>
          <Text style={styles.cardLabel}>CONTROLS</Text>
          <Text style={styles.ctrlLine}>Left / Right : Move</Text>
          <Text style={styles.ctrlLine}>Up : Rotate</Text>
          <Text style={styles.ctrlLine}>Down : Soft drop</Text>
          <Text style={styles.ctrlLine}>OK : Hard drop</Text>
          <Text style={styles.ctrlLine}>Play/Pause : Hold piece</Text>
          <Text style={styles.ctrlLine}>Menu : Pause</Text>
          <Text style={styles.ctrlLine}>Back : Exit</Text>
        </View>
      </View>

      <View style={styles.boardFrame}>
        <View style={styles.board}>
          {renderedGrid.map((row, r) => (
            <View key={r} style={styles.boardRow}>
              {row.map((cell, c) => (
                <View
                  key={c}
                  style={[
                    styles.cell,
                    cell.color && !cell.ghost
                      ? {
                          backgroundColor: cell.color,
                          borderColor: 'rgba(255,255,255,0.28)',
                        }
                      : null,
                    cell.color && cell.ghost
                      ? {
                          backgroundColor: 'rgba(255,255,255,0.06)',
                          borderColor: cell.color,
                        }
                      : null,
                  ]}
                />
              ))}
            </View>
          ))}
        </View>

        {(game.paused || game.gameOver) && (
          <View style={styles.overlay}>
            <Text style={styles.overlayTitle}>
              {game.gameOver ? 'GAME OVER' : 'PAUSED'}
            </Text>
            <Text style={styles.overlaySub}>
              {game.gameOver
                ? `Final Score: ${game.score}`
                : 'Press OK or Menu to resume'}
            </Text>
            <Text style={styles.overlayHint}>
              {game.gameOver ? 'Press OK for a new game' : 'Press Back to exit'}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.rightPanel}>
        <View style={styles.card}>
          <Text style={styles.cardLabel}>NEXT</Text>
          <MiniPiece pieceKey={game.nextKey} />
        </View>

        <View style={styles.statCard}>
          <Text style={styles.cardLabel}>SCORE</Text>
          <Text style={styles.statVal}>{game.score}</Text>
        </View>

        <View style={styles.statCard}>
          <Text style={styles.cardLabel}>BEST</Text>
          <Text style={styles.statValAccent}>{game.bestScore}</Text>
        </View>

        <View style={styles.statRow}>
          <View style={[styles.statCard, styles.statHalf]}>
            <Text style={styles.cardLabel}>LEVEL</Text>
            <Text style={styles.statSmall}>{game.level}</Text>
          </View>
          <View style={[styles.statCard, styles.statHalf]}>
            <Text style={styles.cardLabel}>LINES</Text>
            <Text style={styles.statSmall}>{game.lines}</Text>
          </View>
        </View>

        <Text style={styles.statusText}>{game.status}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0c101b',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 36,
    paddingHorizontal: 40,
  },
  leftPanel: {width: 300, gap: 18},
  rightPanel: {width: 300, gap: 16},
  kicker: {
    color: '#38bdf8',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 3,
  },
  title: {
    color: '#f8fafc',
    fontSize: 48,
    fontWeight: '800',
    marginTop: -10,
  },
  card: {
    backgroundColor: '#151c2e',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#24304c',
    padding: 18,
    alignItems: 'center',
    minHeight: 132,
  },
  controlsCard: {
    backgroundColor: '#151c2e',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#24304c',
    padding: 18,
    gap: 6,
  },
  cardLabel: {
    color: '#8899b8',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 8,
  },
  ctrlLine: {
    color: '#cbd5e1',
    fontSize: 16,
  },
  miniEmpty: {
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniEmptyText: {color: '#475569', fontSize: 24, fontWeight: '700'},
  miniGrid: {gap: 3, paddingTop: 4},
  miniRow: {flexDirection: 'row', gap: 3},
  miniCell: {
    width: 22,
    height: 22,
    borderRadius: 4,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  boardFrame: {
    padding: 10,
    borderRadius: 18,
    backgroundColor: '#161e31',
    borderWidth: 2,
    borderColor: '#2b3959',
    position: 'relative',
  },
  board: {
    width: COLS * CELL,
    height: ROWS * CELL,
    backgroundColor: '#0a0e18',
    borderRadius: 8,
    overflow: 'hidden',
  },
  boardRow: {flexDirection: 'row'},
  cell: {
    width: CELL,
    height: CELL,
    borderWidth: 1,
    borderColor: '#141c2f',
    borderRadius: 4,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10, 14, 24, 0.86)',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  overlayTitle: {
    color: '#ffb02e',
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: 3,
  },
  overlaySub: {
    color: '#f8fafc',
    fontSize: 22,
    fontWeight: '700',
    marginTop: 12,
  },
  overlayHint: {
    color: '#94a3b8',
    fontSize: 16,
    marginTop: 10,
  },
  statCard: {
    backgroundColor: '#151c2e',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#24304c',
    paddingVertical: 14,
    paddingHorizontal: 18,
  },
  statRow: {flexDirection: 'row', gap: 12},
  statHalf: {flex: 1},
  statVal: {color: '#f8fafc', fontSize: 32, fontWeight: '800'},
  statValAccent: {color: '#ffb02e', fontSize: 32, fontWeight: '800'},
  statSmall: {color: '#38bdf8', fontSize: 28, fontWeight: '800'},
  statusText: {
    color: '#94a3b8',
    fontSize: 16,
    textAlign: 'center',
    marginTop: 4,
  },
});
