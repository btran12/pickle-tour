import type { RosterPlayer, Team, TournamentType } from '../types'

/** Roughly how many teams a round-robin group should hold. */
export const TARGET_GROUP_SIZE = 4
/** Never split the field into groups smaller than this. */
export const MIN_GROUP_SIZE = 3

/**
 * Number of teams to base a recommendation on. Once teams exist they are
 * authoritative; before that, estimate from the registered players.
 */
export function estimateTeamCount(
  teams: Team[],
  players: RosterPlayer[],
  tType: TournamentType,
): number {
  if (teams.length) return teams.length
  return tType === 'doubles' ? Math.floor(players.length / 2) : players.length
}

/**
 * Suggested group count for a field of `teamCount` teams: aim for groups of
 * about four, but never create groups smaller than three teams. The result is
 * clamped to the number of groups the app supports.
 */
export function recommendGroupCount(teamCount: number, maxGroups = 8): number {
  if (teamCount < 2) return 1
  const ideal = Math.round(teamCount / TARGET_GROUP_SIZE)
  const byMinSize = Math.max(1, Math.floor(teamCount / MIN_GROUP_SIZE))
  return Math.max(1, Math.min(maxGroups, ideal, byMinSize))
}
