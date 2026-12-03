import { CareerPosition, CareerProfile, MatchStatsSnapshot, PlayerAttributes } from './types';

const STORAGE_KEY = 'rising_star_football_career_v1';

export function computeOverallRating(attrs: PlayerAttributes): number {
  const avg =
    attrs.pace * 0.2 +
    attrs.shooting * 0.2 +
    attrs.passing * 0.18 +
    attrs.dribbling * 0.2 +
    attrs.stamina * 0.12 +
    attrs.defending * 0.1;
  return Math.max(50, Math.min(99, Math.round(avg)));
}

export function createDefaultCareerProfile(): CareerProfile {
  const attributes: PlayerAttributes = {
    pace: 75,
    shooting: 74,
    passing: 73,
    dribbling: 76,
    defending: 62,
    stamina: 74,
  };
  return {
    playerName: 'Alex Mercer',
    clubName: 'Northbridge FC',
    position: 'ST',
    shirtNumber: 10,
    overall: computeOverallRating(attributes),
    xp: 0,
    xpToNextLevel: 250,
    attributes,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goals: 0,
      assists: 0,
      passesCompleted: 0,
      shots: 0,
      averageRating: 6.5,
    },
  };
}

export function loadCareerProfile(): CareerProfile {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createDefaultCareerProfile();
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultCareerProfile();
    const parsed = JSON.parse(raw) as Partial<CareerProfile>;
    const defaults = createDefaultCareerProfile();
    const attributes: PlayerAttributes = {
      ...defaults.attributes,
      ...(parsed.attributes || {}),
    };
    return {
      ...defaults,
      ...parsed,
      attributes,
      overall: computeOverallRating(attributes),
      stats: {
        ...defaults.stats,
        ...(parsed.stats || {}),
      },
    };
  } catch {
    return createDefaultCareerProfile();
  }
}

export function saveCareerProfile(profile: CareerProfile): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function updateCareerProfileIdentity(
  profile: CareerProfile,
  updates: { playerName?: string; position?: CareerPosition; shirtNumber?: number },
): CareerProfile {
  const next: CareerProfile = {
    ...profile,
    playerName: (updates.playerName ?? profile.playerName).trim().slice(0, 24) || 'Alex Mercer',
    position: updates.position ?? profile.position,
    shirtNumber: Math.max(1, Math.min(99, Math.round(updates.shirtNumber ?? profile.shirtNumber))),
  };
  saveCareerProfile(next);
  return next;
}

export interface CareerProgressionResult {
  updatedProfile: CareerProfile;
  xpEarned: number;
  levelsGained: number;
  ovrDelta: number;
}

export function applyMatchResultToCareer(
  profile: CareerProfile,
  match: MatchStatsSnapshot,
): CareerProgressionResult {
  const prevMatches = profile.stats.matchesPlayed;
  const totalMatches = prevMatches + 1;
  const won = match.homeScore > match.awayScore;
  const drew = match.homeScore === match.awayScore;
  const lost = match.homeScore < match.awayScore;

  const xpEarned = Math.round(
    80 +
      (won ? 90 : drew ? 45 : 20) +
      match.userGoals * 45 +
      match.userAssists * 30 +
      match.userPassesCompleted * 5 +
      Math.max(0, match.matchRating - 6) * 25,
  );

  let xp = profile.xp + xpEarned;
  let xpToNext = profile.xpToNextLevel;
  let levelsGained = 0;
  const attributes: PlayerAttributes = { ...profile.attributes };

  while (xp >= xpToNext) {
    xp -= xpToNext;
    levelsGained += 1;
    xpToNext = Math.round(xpToNext * 1.25);

    // Upgrade attributes biased toward player's career position & match performance
    attributes.pace = Math.min(99, attributes.pace + 1);
    attributes.stamina = Math.min(99, attributes.stamina + 1);
    if (profile.position === 'ST') {
      attributes.shooting = Math.min(99, attributes.shooting + 2);
      attributes.dribbling = Math.min(99, attributes.dribbling + 1);
    } else if (profile.position === 'CAM' || profile.position === 'CM') {
      attributes.passing = Math.min(99, attributes.passing + 2);
      attributes.dribbling = Math.min(99, attributes.dribbling + 1);
    } else {
      attributes.defending = Math.min(99, attributes.defending + 2);
      attributes.passing = Math.min(99, attributes.passing + 1);
    }
  }

  const prevWeightedAvg = profile.stats.averageRating * prevMatches;
  const nextAvgRating = Number(((prevWeightedAvg + match.matchRating) / totalMatches).toFixed(2));
  const nextOverall = computeOverallRating(attributes);

  const updatedProfile: CareerProfile = {
    ...profile,
    overall: nextOverall,
    xp,
    xpToNextLevel: xpToNext,
    attributes,
    stats: {
      matchesPlayed: totalMatches,
      wins: profile.stats.wins + (won ? 1 : 0),
      draws: profile.stats.draws + (drew ? 1 : 0),
      losses: profile.stats.losses + (lost ? 1 : 0),
      goals: profile.stats.goals + match.userGoals,
      assists: profile.stats.assists + match.userAssists,
      passesCompleted: profile.stats.passesCompleted + match.userPassesCompleted,
      shots: profile.stats.shots + match.userShots,
      averageRating: nextAvgRating,
    },
  };

  saveCareerProfile(updatedProfile);

  return {
    updatedProfile,
    xpEarned,
    levelsGained,
    ovrDelta: nextOverall - profile.overall,
  };
}

export function resetCareerProfile(): CareerProfile {
  const fresh = createDefaultCareerProfile();
  saveCareerProfile(fresh);
  return fresh;
}
