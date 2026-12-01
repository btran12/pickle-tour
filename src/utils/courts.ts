import type { Match, ScheduleEntry, TournamentState } from '../types'

export const DEFAULT_START_TIME = '09:00'

function timeToMinutes(time: string): number {
  const [h, m] = (time || DEFAULT_START_TIME).split(':')
  const hours = Number(h)
  const minutes = Number(m)
  return (Number.isFinite(hours) ? hours : 9) * 60 + (Number.isFinite(minutes) ? minutes : 0)
}

function minutesToTime(total: number): string {
  const hours = Math.floor(total / 60) % 24
  const minutes = ((total % 60) + 60) % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

const isBye = (team: unknown) => Boolean(team && (team as { isBye?: boolean }).isBye)

/** A match that has two real teams and still needs to be played. */
export function isPlayable(match: Match): boolean {
  return match.status !== 'done'
    && !!match.teamA && !!match.teamB
    && !isBye(match.teamA) && !isBye(match.teamB)
}

/** Matches in the order courts should pick them up: round robin, then bracket. */
export function schedulingOrder(state: TournamentState): Match[] {
  const out: Match[] = []
  Object.keys(state.rrMatches)
    .sort((a, b) => Number(a) - Number(b))
    .forEach(gi => out.push(...state.rrMatches[gi]))
  out.push(...state.bracketMatches)
  if (state.thirdPlaceMatch && !out.some(m => m.id === state.thirdPlaceMatch!.id)) {
    out.push(state.thirdPlaceMatch)
  }
  return out
}

export interface CourtSlot {
  match: Match
  entry: ScheduleEntry
}

/** Matches assigned to a court, in the order they will be played. */
export function courtSlots(state: TournamentState, courtId: number): CourtSlot[] {
  const byId = new Map(schedulingOrder(state).map(m => [m.id, m]))
  const slots: CourtSlot[] = []
  for (const mid in state.schedule) {
    const entry = state.schedule[Number(mid)]
    const match = byId.get(Number(mid))
    if (entry && match && entry.courtId === courtId) slots.push({ match, entry })
  }
  return slots.sort((a, b) => a.entry.time.localeCompare(b.entry.time) || a.match.id - b.match.id)
}

/** Drop schedule entries whose match no longer exists. */
export function pruneSchedule(
  state: TournamentState,
  schedule: Record<number, ScheduleEntry> = state.schedule,
): Record<number, ScheduleEntry> {
  const ids = new Set(schedulingOrder(state).map(m => m.id))
  const out: Record<number, ScheduleEntry> = {}
  for (const mid in schedule) {
    if (ids.has(Number(mid))) out[Number(mid)] = schedule[Number(mid)]
  }
  return out
}

/**
 * Fill in courts for every playable match that does not have one yet. Matches
 * are placed on the court with the fewest matches still to play, so a court
 * freed by a finished game immediately receives the next waiting match.
 */
export function fillCourtAssignments(
  state: TournamentState,
  base: Record<number, ScheduleEntry> = state.schedule,
): Record<number, ScheduleEntry> {
  if (!state.courts.length) return {}

  const matchById = new Map(schedulingOrder(state).map(m => [m.id, m]))
  const courtIds = new Set(state.courts.map(c => c.id))
  // Keep finished matches (for the record) and playable ones; drop stale,
  // removed-court, or not-yet-decided entries so a TBD slot never shows a court.
  const schedule: Record<number, ScheduleEntry> = {}
  for (const mid in base) {
    const match = matchById.get(Number(mid))
    const entry = base[Number(mid)]
    if (match && entry && courtIds.has(entry.courtId) && (match.status === 'done' || isPlayable(match))) {
      schedule[match.id] = entry
    }
  }

  const waiting: Record<number, number> = {}
  const slots: Record<number, number> = {}
  state.courts.forEach(c => { waiting[c.id] = 0; slots[c.id] = 0 })
  for (const mid in schedule) {
    const entry = schedule[Number(mid)]
    if (!entry || slots[entry.courtId] === undefined) continue
    slots[entry.courtId]++
    const match = matchById.get(Number(mid))
    if (match && match.status !== 'done') waiting[entry.courtId]++
  }

  const start = timeToMinutes(state.settings.startTime)
  const duration = Math.max(1, state.settings.matchDuration)

  for (const match of schedulingOrder(state)) {
    if (!isPlayable(match) || schedule[match.id]) continue
    let court = state.courts[0]
    for (const candidate of state.courts) {
      if (waiting[candidate.id] < waiting[court.id]) court = candidate
      else if (waiting[candidate.id] === waiting[court.id] && slots[candidate.id] < slots[court.id]) court = candidate
    }
    schedule[match.id] = {
      courtId: court.id,
      time: minutesToTime(start + slots[court.id] * duration),
    }
    slots[court.id]++
    waiting[court.id]++
  }

  return schedule
}

/**
 * Rebuild the whole pending schedule from scratch. Completed matches keep the
 * court they were played on; everything still to play is redistributed across
 * the current courts.
 */
export function rebuildCourtSchedule(state: TournamentState): Record<number, ScheduleEntry> {
  if (!state.courts.length) return {}
  const kept: Record<number, ScheduleEntry> = {}
  const matchById = new Map(schedulingOrder(state).map(m => [m.id, m]))
  for (const mid in state.schedule) {
    const match = matchById.get(Number(mid))
    const entry = state.schedule[Number(mid)]
    if (match && match.status === 'done' && entry && state.courts.some(c => c.id === entry.courtId)) {
      kept[match.id] = entry
    }
  }
  return fillCourtAssignments(state, kept)
}
