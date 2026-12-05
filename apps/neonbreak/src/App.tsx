/**
 * NeonBreak for Vega OS.
 *
 * Offline retro brick breaker tailored for the Fire TV remote. Features 5
 * handcrafted stages, multi-hit armored bricks, falling power-ups (Wide Paddle,
 * Slow Ball, Extra Life), angled bounce physics, and smooth D-pad steering.
 *
 * Remote controls:
 *   Left / Right  Steer paddle
 *   OK            Launch ball / Pause / Restart on Game Over
 *   Menu          Pause / Resume
 *   Back          Exit to launcher
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {BackHandler, StyleSheet, Text, View} from 'react-native';
import {
  useHideSplashScreenCallback,
  usePreventHideSplashScreen,
  useTVEventHandler,
  type HWEvent,
} from '@amazon-devices/react-native-kepler';

const ARENA_W = 1040;
const ARENA_H = 600;
const PADDLE_H = 18;
const PADDLE_Y = ARENA_H - 42;
const BASE_PADDLE_W = 156;
const WIDE_PADDLE_W = 228;
const BALL_R = 10;
const BRICK_COLS = 10;
const BRICK_GAP = 8;
const BRICK_PAD_X = 28;
const BRICK_TOP = 38;
const BRICK_W = Math.floor(
  (ARENA_W - BRICK_PAD_X * 2 - BRICK_GAP * (BRICK_COLS - 1)) / BRICK_COLS,
);
const BRICK_H = 28;
const TICK_MS = 16;

type Brick = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  color: string;
};

type PowerKind = 'wide' | 'life' | 'slow';
type PowerUp = {
  id: number;
  x: number;
  y: number;
  kind: PowerKind;
};

const ROW_COLORS = ['#fb7185', '#fb923c', '#facc15', '#4ade80', '#38bdf8', '#a78bfa'];

const STAGES: Array<{name: string; rows: string[]}> = [
  {
    name: 'Neon Arcade',
    rows: [
      '1111111111',
      '1111111111',
      '1112222111',
      '1111111111',
      '0111111110',
    ],
  },
  {
    name: 'Twin Fortress',
    rows: [
      '2220000222',
      '2120110212',
      '2121221212',
      '1111111111',
      '0110110110',
    ],
  },
  {
    name: 'Prism Diamond',
    rows: [
      '0000220000',
      '0002112000',
      '0021221200',
      '0211111120',
      '0011221100',
      '0001111000',
    ],
  },
  {
    name: 'Laser Lanes',
    rows: [
      '2020220202',
      '1010110101',
      '2222222222',
      '1010110101',
      '1110220111',
    ],
  },
  {
    name: 'Citadel Core',
    rows: [
      '2222222222',
      '2111221112',
      '2122112212',
      '2111221112',
      '1111111111',
      '0022222200',
    ],
  },
];

const buildBricks = (stageIdx: number): Brick[] => {
  const stage = STAGES[stageIdx % STAGES.length];
  const bricks: Brick[] = [];
  stage.rows.forEach((line, r) => {
    for (let c = 0; c < Math.min(BRICK_COLS, line.length); c++) {
      const hp = parseInt(line[c], 10) || 0;
      if (hp <= 0) continue;
      bricks.push({
        id: `${stageIdx}-${r}-${c}`,
        x: BRICK_PAD_X + c * (BRICK_W + BRICK_GAP),
        y: BRICK_TOP + r * (BRICK_H + BRICK_GAP),
        w: BRICK_W,
        h: BRICK_H,
        hp,
        maxHp: hp,
        color: ROW_COLORS[r % ROW_COLORS.length],
      });
    }
  });
  return bricks;
};

type RenderState = {
  paddleX: number;
  paddleW: number;
  ballX: number;
  ballY: number;
  bricks: Brick[];
  powerUps: PowerUp[];
  score: number;
  best: number;
  lives: number;
  stage: number;
  launched: boolean;
  paused: boolean;
  gameOver: boolean;
  banner: string;
};

export const App = () => {
  usePreventHideSplashScreen();
  const hideSplashScreenCallback = useHideSplashScreenCallback();

  const stateRef = useRef({
    paddleX: (ARENA_W - BASE_PADDLE_W) / 2,
    paddleW: BASE_PADDLE_W,
    wideUntil: 0,
    ballX: ARENA_W / 2,
    ballY: PADDLE_Y - BALL_R - 2,
    vx: 5.4,
    vy: -6.4,
    bricks: buildBricks(0),
    powerUps: [] as PowerUp[],
    nextPowId: 1,
    score: 0,
    best: 0,
    lives: 3,
    stage: 0,
    launched: false,
    paused: false,
    gameOver: false,
    banner: 'Stage 1: Neon Arcade - Press OK to launch',
  });

  const [view, setView] = useState<RenderState>(() => ({
    paddleX: stateRef.current.paddleX,
    paddleW: stateRef.current.paddleW,
    ballX: stateRef.current.ballX,
    ballY: stateRef.current.ballY,
    bricks: stateRef.current.bricks,
    powerUps: [],
    score: 0,
    best: 0,
    lives: 3,
    stage: 0,
    launched: false,
    paused: false,
    gameOver: false,
    banner: stateRef.current.banner,
  }));

  const syncView = useCallback(() => {
    const s = stateRef.current;
    setView({
      paddleX: s.paddleX,
      paddleW: s.paddleW,
      ballX: s.ballX,
      ballY: s.ballY,
      bricks: s.bricks,
      powerUps: s.powerUps,
      score: s.score,
      best: s.best,
      lives: s.lives,
      stage: s.stage,
      launched: s.launched,
      paused: s.paused,
      gameOver: s.gameOver,
      banner: s.banner,
    });
  }, []);

  const resetBallOnPaddle = useCallback(() => {
    const s = stateRef.current;
    s.launched = false;
    s.ballX = s.paddleX + s.paddleW / 2;
    s.ballY = PADDLE_Y - BALL_R - 2;
    const speedBoost = Math.min(2.6, s.stage * 0.45);
    s.vx = (Math.random() > 0.5 ? 1 : -1) * (5.2 + speedBoost * 0.6);
    s.vy = -(6.2 + speedBoost);
  }, []);

  const restartGame = useCallback(() => {
    const s = stateRef.current;
    s.paddleW = BASE_PADDLE_W;
    s.paddleX = (ARENA_W - BASE_PADDLE_W) / 2;
    s.wideUntil = 0;
    s.bricks = buildBricks(0);
    s.powerUps = [];
    s.score = 0;
    s.lives = 3;
    s.stage = 0;
    s.paused = false;
    s.gameOver = false;
    s.banner = `Stage 1: ${STAGES[0].name} - Press OK to launch`;
    resetBallOnPaddle();
    syncView();
  }, [resetBallOnPaddle, syncView]);

  useEffect(() => {
    const id = setInterval(() => {
      const s = stateRef.current;
      if (s.paused || s.gameOver) return;

      const now = Date.now();
      if (s.wideUntil > 0 && now > s.wideUntil) {
        s.wideUntil = 0;
        const center = s.paddleX + s.paddleW / 2;
        s.paddleW = BASE_PADDLE_W;
        s.paddleX = Math.max(0, Math.min(ARENA_W - s.paddleW, center - s.paddleW / 2));
      }

      if (!s.launched) {
        s.ballX = s.paddleX + s.paddleW / 2;
        s.ballY = PADDLE_Y - BALL_R - 2;
        syncView();
        return;
      }

      s.ballX += s.vx;
      s.ballY += s.vy;

      // Wall bounce
      if (s.ballX - BALL_R <= 0) {
        s.ballX = BALL_R;
        s.vx = Math.abs(s.vx);
      } else if (s.ballX + BALL_R >= ARENA_W) {
        s.ballX = ARENA_W - BALL_R;
        s.vx = -Math.abs(s.vx);
      }
      if (s.ballY - BALL_R <= 0) {
        s.ballY = BALL_R;
        s.vy = Math.abs(s.vy);
      }

      // Paddle bounce
      if (
        s.vy > 0 &&
        s.ballY + BALL_R >= PADDLE_Y &&
        s.ballY - BALL_R <= PADDLE_Y + PADDLE_H &&
        s.ballX + BALL_R >= s.paddleX &&
        s.ballX - BALL_R <= s.paddleX + s.paddleW
      ) {
        const hitPos = (s.ballX - (s.paddleX + s.paddleW / 2)) / (s.paddleW / 2);
        const speed = Math.hypot(s.vx, s.vy);
        const angle = hitPos * (Math.PI * 0.36);
        s.vx = Math.sin(angle) * speed;
        s.vy = -Math.max(4.4, Math.cos(angle) * speed);
        s.ballY = PADDLE_Y - BALL_R - 1;
      }

      // Brick collisions
      let hitIndex = -1;
      for (let i = 0; i < s.bricks.length; i++) {
        const b = s.bricks[i];
        if (
          s.ballX + BALL_R >= b.x &&
          s.ballX - BALL_R <= b.x + b.w &&
          s.ballY + BALL_R >= b.y &&
          s.ballY - BALL_R <= b.y + b.h
        ) {
          hitIndex = i;
          const overlapL = s.ballX + BALL_R - b.x;
          const overlapR = b.x + b.w - (s.ballX - BALL_R);
          const overlapT = s.ballY + BALL_R - b.y;
          const overlapB = b.y + b.h - (s.ballY - BALL_R);
          const minX = Math.min(overlapL, overlapR);
          const minY = Math.min(overlapT, overlapB);
          if (minX < minY) s.vx = -s.vx;
          else s.vy = -s.vy;
          break;
        }
      }

      if (hitIndex >= 0) {
        const nextBricks = [...s.bricks];
        const target = {...nextBricks[hitIndex], hp: nextBricks[hitIndex].hp - 1};
        if (target.hp <= 0) {
          nextBricks.splice(hitIndex, 1);
          s.score += target.maxHp > 1 ? 150 : 100;
          if (Math.random() < 0.16) {
            const roll = Math.random();
            const kind: PowerKind =
              roll < 0.5 ? 'wide' : roll < 0.8 ? 'slow' : 'life';
            s.powerUps = [
              ...s.powerUps,
              {id: s.nextPowId++, x: target.x + target.w / 2, y: target.y + target.h / 2, kind},
            ];
          }
        } else {
          nextBricks[hitIndex] = target;
          s.score += 50;
        }
        s.best = Math.max(s.best, s.score);
        s.bricks = nextBricks;

        if (s.bricks.length === 0) {
          s.stage += 1;
          s.score += 500;
          s.best = Math.max(s.best, s.score);
          s.bricks = buildBricks(s.stage);
          s.powerUps = [];
          const stageName = STAGES[s.stage % STAGES.length].name;
          s.banner = `Stage ${s.stage + 1}: ${stageName} - Press OK to launch`;
          resetBallOnPaddle();
        }
      }

      // Power-ups update
      if (s.powerUps.length > 0) {
        const kept: PowerUp[] = [];
        for (const p of s.powerUps) {
          const ny = p.y + 3.4;
          const caught =
            ny + 14 >= PADDLE_Y &&
            ny - 14 <= PADDLE_Y + PADDLE_H &&
            p.x + 22 >= s.paddleX &&
            p.x - 22 <= s.paddleX + s.paddleW;
          if (caught) {
            if (p.kind === 'wide') {
              const center = s.paddleX + s.paddleW / 2;
              s.paddleW = WIDE_PADDLE_W;
              s.paddleX = Math.max(0, Math.min(ARENA_W - s.paddleW, center - s.paddleW / 2));
              s.wideUntil = now + 12000;
              s.banner = 'Wide Paddle!';
            } else if (p.kind === 'life') {
              s.lives = Math.min(5, s.lives + 1);
              s.banner = '+1 Extra Life!';
            } else {
              s.vx *= 0.82;
              s.vy *= 0.82;
              s.banner = 'Slow Motion Ball!';
            }
          } else if (ny < ARENA_H + 20) {
            kept.push({...p, y: ny});
          }
        }
        s.powerUps = kept;
      }

      // Missed ball
      if (s.ballY - BALL_R > ARENA_H) {
        s.lives -= 1;
        s.powerUps = [];
        if (s.lives <= 0) {
          s.gameOver = true;
          s.banner = `Game Over - Final Score ${s.score} - Press OK to retry`;
        } else {
          s.banner = `${s.lives} ${s.lives === 1 ? 'life' : 'lives'} left - Press OK to launch`;
          resetBallOnPaddle();
        }
      }

      syncView();
    }, TICK_MS);
    return () => clearInterval(id);
  }, [resetBallOnPaddle, syncView]);

  useTVEventHandler(
    useCallback(
      (event: HWEvent) => {
        if (event.eventKeyAction !== 0) return;
        const s = stateRef.current;
        const type = event.eventType;
        const step = 58;
        if (type === 'dpadLeft') {
          if (s.paused || s.gameOver) return;
          s.paddleX = Math.max(0, s.paddleX - step);
          if (!s.launched) s.ballX = s.paddleX + s.paddleW / 2;
          syncView();
        } else if (type === 'dpadRight') {
          if (s.paused || s.gameOver) return;
          s.paddleX = Math.min(ARENA_W - s.paddleW, s.paddleX + step);
          if (!s.launched) s.ballX = s.paddleX + s.paddleW / 2;
          syncView();
        } else if (type === 'select') {
          if (s.gameOver) {
            restartGame();
          } else if (s.paused) {
            s.paused = false;
            s.banner = `Stage ${s.stage + 1}: ${STAGES[s.stage % STAGES.length].name}`;
            syncView();
          } else if (!s.launched) {
            s.launched = true;
            s.banner = `Stage ${s.stage + 1}: ${STAGES[s.stage % STAGES.length].name}`;
            syncView();
          } else {
            s.paused = true;
            s.banner = 'Paused - Press OK or Menu to resume';
            syncView();
          }
        } else if (type === 'menu') {
          if (s.gameOver) {
            restartGame();
          } else {
            s.paused = !s.paused;
            s.banner = s.paused
              ? 'Paused - Press OK or Menu to resume'
              : `Stage ${s.stage + 1}: ${STAGES[s.stage % STAGES.length].name}`;
            syncView();
          }
        }
      },
      [restartGame, syncView],
    ),
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => false);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    hideSplashScreenCallback();
  }, [hideSplashScreenCallback]);

  return (
    <View style={styles.container}>
      <View style={styles.hud}>
        <View>
          <Text style={styles.kicker}>ARCADE BREAKER</Text>
          <Text style={styles.title}>NeonBreak</Text>
        </View>
        <View style={styles.stats}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>SCORE</Text>
            <Text style={styles.statVal}>{view.score}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>BEST</Text>
            <Text style={styles.statValAccent}>{view.best}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>STAGE</Text>
            <Text style={styles.statVal}>{view.stage + 1}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>LIVES</Text>
            <Text style={styles.livesVal}>{'● '.repeat(Math.max(0, view.lives)).trim() || '-'}</Text>
          </View>
        </View>
      </View>

      <View style={styles.arena}>
        {view.bricks.map(b => (
          <View
            key={b.id}
            style={[
              styles.brick,
              {
                left: b.x,
                top: b.y,
                width: b.w,
                height: b.h,
                backgroundColor: b.color,
                opacity: b.hp > 1 ? 1 : 0.85,
                borderColor: b.hp > 1 ? '#ffffff' : 'rgba(255,255,255,0.2)',
                borderWidth: b.hp > 1 ? 2.5 : 1,
              },
            ]}
          />
        ))}

        {view.powerUps.map(p => (
          <View
            key={p.id}
            style={[
              styles.powerUp,
              {
                left: p.x - 22,
                top: p.y - 12,
                backgroundColor:
                  p.kind === 'wide' ? '#38bdf8' : p.kind === 'life' ? '#4ade80' : '#c084fc',
              },
            ]}>
            <Text style={styles.powerUpText}>
              {p.kind === 'wide' ? 'WIDE' : p.kind === 'life' ? '+1UP' : 'SLOW'}
            </Text>
          </View>
        ))}

        <View
          style={[
            styles.paddle,
            {left: view.paddleX, top: PADDLE_Y, width: view.paddleW},
          ]}
        />

        <View
          style={[
            styles.ball,
            {left: view.ballX - BALL_R, top: view.ballY - BALL_R},
          ]}
        />

        {(view.paused || view.gameOver) && (
          <View style={styles.overlay}>
            <Text style={styles.overlayTitle}>
              {view.gameOver ? 'GAME OVER' : 'PAUSED'}
            </Text>
            <Text style={styles.overlaySub}>
              {view.gameOver ? `Score: ${view.score}` : 'Press OK to keep playing'}
            </Text>
          </View>
        )}
      </View>

      <Text style={styles.banner}>{view.banner}</Text>
      <Text style={styles.hint}>
        Left / Right move paddle   OK launch / pause   Menu pause   Back exit
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090d16',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
    paddingVertical: 18,
  },
  hud: {
    width: ARENA_W,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  kicker: {color: '#38bdf8', fontSize: 13, fontWeight: '700', letterSpacing: 3},
  title: {color: '#f8fafc', fontSize: 40, fontWeight: '800', lineHeight: 44},
  stats: {flexDirection: 'row', gap: 12},
  statBox: {
    backgroundColor: '#131b2c',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#22304c',
    paddingHorizontal: 16,
    paddingVertical: 8,
    minWidth: 108,
    alignItems: 'center',
  },
  statLabel: {color: '#7c8ea8', fontSize: 11, fontWeight: '700', letterSpacing: 2},
  statVal: {color: '#f8fafc', fontSize: 22, fontWeight: '800'},
  statValAccent: {color: '#ffb02e', fontSize: 22, fontWeight: '800'},
  livesVal: {color: '#fb7185', fontSize: 20, fontWeight: '800'},
  arena: {
    width: ARENA_W,
    height: ARENA_H,
    backgroundColor: '#0e1424',
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#253456',
    position: 'relative',
    overflow: 'hidden',
  },
  brick: {
    position: 'absolute',
    borderRadius: 6,
  },
  powerUp: {
    position: 'absolute',
    width: 44,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  powerUpText: {
    color: '#090d16',
    fontSize: 11,
    fontWeight: '900',
  },
  paddle: {
    position: 'absolute',
    height: PADDLE_H,
    borderRadius: 9,
    backgroundColor: '#f8fafc',
    borderWidth: 2,
    borderColor: '#38bdf8',
  },
  ball: {
    position: 'absolute',
    width: BALL_R * 2,
    height: BALL_R * 2,
    borderRadius: BALL_R,
    backgroundColor: '#ffb02e',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(9, 13, 22, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayTitle: {
    color: '#ffb02e',
    fontSize: 44,
    fontWeight: '800',
    letterSpacing: 3,
  },
  overlaySub: {
    color: '#f8fafc',
    fontSize: 22,
    fontWeight: '600',
    marginTop: 10,
  },
  banner: {
    color: '#ffb02e',
    fontSize: 20,
    fontWeight: '700',
    marginTop: 14,
  },
  hint: {
    color: '#7c8ea8',
    fontSize: 15,
    marginTop: 4,
  },
});
