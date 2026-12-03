import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialBallState,
  kickBall,
  resetBallToCenter,
  stepBallPhysics,
} from './BallPhysics';
import {
  applyMatchResultToCareer,
  computeOverallRating,
  createDefaultCareerProfile,
} from './CareerManager';
import {
  calculateMatchRating,
  createInitialPlayers,
  MatchManager,
} from './MatchManager';
import { selectPassTarget } from './PlayerController';
import { PITCH_CONFIG } from './types';

test('BallPhysics detects home goal when ball crosses +X goal line inside posts & crossbar', () => {
  const ball = createInitialBallState();
  ball.x = PITCH_CONFIG.HALF_LENGTH - 0.5;
  ball.y = 1.0;
  ball.z = 0.4;
  kickBall(ball, 1, 0, 18, 0.5, 'home', 'home_ST');

  let scoredBy: string | null = null;
  for (let i = 0; i < 20; i++) {
    const res = stepBallPhysics(ball, 0.016, true);
    if (res.scoredBy) {
      scoredBy = res.scoredBy;
      break;
    }
  }
  assert.equal(scoredBy, 'home');
});

test('BallPhysics collides with goalpost and rebounds without scoring when hitting post outside mouth', () => {
  const ball = createInitialBallState();
  ball.x = PITCH_CONFIG.HALF_LENGTH - 1.0;
  ball.y = 1.1;
  ball.z = PITCH_CONFIG.GOAL_HALF_WIDTH;
  ball.vx = 14;
  ball.vz = 0;

  let hitPost = false;
  let scored = false;
  for (let i = 0; i < 15; i++) {
    const res = stepBallPhysics(ball, 0.016, true);
    if (res.hitPost) hitPost = true;
    if (res.scoredBy) scored = true;
  }
  assert.equal(hitPost, true);
  assert.equal(scored, false);
  assert.ok(ball.vx < 0, 'Ball should bounce backward off goalpost');
});

test('BallPhysics ground bounce and resetBallToCenter work properly', () => {
  const ball = createInitialBallState();
  ball.y = 2.5;
  ball.vy = -4.0;
  let bounced = false;
  for (let i = 0; i < 60; i++) {
    const res = stepBallPhysics(ball, 0.016, true);
    if (res.bouncedGround) bounced = true;
  }
  assert.equal(bounced, true);
  assert.ok(ball.y >= PITCH_CONFIG.BALL_RADIUS);

  resetBallToCenter(ball);
  assert.equal(ball.x, 0);
  assert.equal(ball.z, 0);
  assert.equal(ball.vx, 0);
});

test('MatchManager tracks 5v5 players, goals, kickoff reset, switching, and full-time transition', () => {
  const players = createInitialPlayers('Alex Mercer', 10);
  assert.equal(players.length, 10);
  assert.equal(players.filter((p) => p.team === 'home').length, 5);
  assert.equal(players.filter((p) => p.team === 'away').length, 5);
  assert.equal(players.filter((p) => p.role === 'GK').length, 2);

  const mm = new MatchManager();
  mm.startNewMatch('home_ST');
  assert.equal(mm.state, 'playing');

  mm.registerGoal('home', 'home_ST', 'Alex Mercer', 'home_LW');
  assert.equal(mm.homeScore, 1);
  assert.equal(mm.userGoals, 1);
  assert.equal(mm.state, 'goal_celebration');

  // Step through celebration to kickoff
  const step1 = mm.stepClock(2.5);
  assert.equal(step1.kickoffReady, true);
  assert.equal(mm.state, 'playing');

  // Switch player selects closest non-GK teammate to ball
  const switchedId = mm.switchToClosestTeammate(players, -6.0, -8.5);
  assert.equal(switchedId, 'home_LW');
  assert.equal(mm.controlledPlayerId, 'home_LW');

  // Step through remaining match duration to gameover
  const stepEnd = mm.stepClock(PITCH_CONFIG.MATCH_DURATION_SECONDS + 1);
  assert.equal(stepEnd.matchFinished, true);
  assert.equal(mm.state, 'gameover');
});

test('selectPassTarget picks teammate in aiming direction', () => {
  const players = createInitialPlayers('Alex Mercer', 10);
  const passer = players.find((p) => p.id === 'home_ST')!;
  const targetLeft = selectPassTarget(passer, players, -0.3, -1.0);
  assert.equal(targetLeft?.id, 'home_LW');

  const targetRight = selectPassTarget(passer, players, -0.3, 1.0);
  assert.equal(targetRight?.id, 'home_RW');
});

test('CareerManager computes OVR, match rating, and upgrades stats after match win', () => {
  const profile = createDefaultCareerProfile();
  const baseOvr = computeOverallRating(profile.attributes);
  assert.equal(profile.overall, baseOvr);

  const rating = calculateMatchRating({
    homeScore: 3,
    awayScore: 1,
    userGoals: 2,
    userAssists: 1,
    userPassesCompleted: 8,
    userPassesAttempted: 10,
    userTackles: 2,
  });
  assert.ok(rating >= 9.0 && rating <= 10.0);

  const result = applyMatchResultToCareer(profile, {
    homeScore: 3,
    awayScore: 1,
    elapsedSeconds: 90,
    matchDurationSeconds: 90,
    userGoals: 2,
    userAssists: 1,
    userPassesCompleted: 8,
    userPassesAttempted: 10,
    userShots: 4,
    userTackles: 2,
    teamPossessionHome: 58,
    matchRating: rating,
  });

  assert.equal(result.updatedProfile.stats.matchesPlayed, 1);
  assert.equal(result.updatedProfile.stats.wins, 1);
  assert.equal(result.updatedProfile.stats.goals, 2);
  assert.ok(result.xpEarned > 200);
  assert.ok(result.levelsGained >= 1);
  assert.ok(result.updatedProfile.overall >= profile.overall);
});
