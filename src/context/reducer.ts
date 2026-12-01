import type {
  TournamentState, Team, Match, MatchType, HistoryEntry, RosterPlayer, Player,
  WireState, TournamentType, BracketMethod, Page, WsStatus, Role, Settings,
  StageKey, ScheduleEntry,
} from '../types'
import { DEFAULT_STAGE_SCORING, S_CONSTRAINTS, ODD_ONLY } from '../types'
import { initialState } from './initialState'
import { computeStandings, gameWin, scoringForMatch, scoringForStage } from '../utils/scoring'
import { buildBracket, rebuildBracketRounds } from '../utils/bracket'
import { hydrateState } from '../utils/serialization'
import { fillCourtAssignments, pruneSchedule, rebuildCourtSchedule } from '../utils/courts'

// ─── Action Types ────────────────────────────────────

export type Action =
  // Nav
  | { type: 'SET_PAGE'; page: Page }
  | { type: 'SET_RR_GROUP'; gi: number }
  // Session
  | { type: 'SET_TOURNAMENT_ID'; id: string }
  | { type: 'SET_ROLE'; role: Role }
  | { type: 'LOAD_TOURNAMENT_STATE'; state: TournamentState }
  | { type: 'RESET_TOURNAMENT' }
  | { type: 'SET_WS_STATUS'; status: WsStatus; text: string }
  | { type: 'SET_PRESENCE'; count: number }
  | { type: 'SET_TOURNAMENT_NAME'; name: string }
  // Setup
  | { type: 'SET_TTYPE'; value: TournamentType }
  | { type: 'SET_BMETHOD'; value: BracketMethod }
  | { type: 'ADJ_SETTING'; key: keyof Settings; delta: number }
  | { type: 'SET_SETTING'; key: keyof Settings; value: number | boolean | string }
  | { type: 'ADJ_STAGE_SETTING'; stage: StageKey; key: 'winScore'; delta: number }
  | { type: 'SET_STAGE_SETTING'; stage: StageKey; key: 'winScore' | 'winBy2'; value: number | boolean }
  // Teams
  | { type: 'ADD_TEAM'; team: Team }
  | { type: 'EDIT_TEAM'; team: Team }
  | { type: 'REMOVE_TEAM'; id: number }
  | { type: 'CREATE_TEAM'; playerIds: number[]; name?: string }
  | { type: 'UNASSIGN_PLAYER'; teamId: number; playerId: number }
  | { type: 'RANDOMIZE_TEAMS' }
  | { type: 'CLEAR_TEAMS' }
  | { type: 'LOAD_SAMPLE_TEAMS' }
  | { type: 'LOAD_SAMPLE_TEAMS_16' }
  | { type: 'LOAD_SAMPLE_TEAMS_32' }
  // Players
  | { type: 'ADD_PLAYER'; name: string; skill: number }
  | { type: 'EDIT_PLAYER'; id: number; name: string; skill: number }
  | { type: 'REMOVE_PLAYER'; id: number }
  // Groups
  | { type: 'ASSIGN_GROUPS' }
  | { type: 'SYNC_GROUPS' }
  | { type: 'SET_GROUP_COUNT'; count: number }
  | { type: 'MOVE_TEAM'; teamId: number; fromGroupId: number | null; toGroupId: number | null }
  // Courts
  | { type: 'ADD_COURT'; name: string }
  | { type: 'REMOVE_COURT'; id: number }
  | { type: 'AUTO_SCHEDULE'; startTime: string }
  | { type: 'ASSIGN_COURT'; matchId: number; courtId: number; time: string }
  // Round Robin
  | { type: 'START_RR' }
  // Score
  | { type: 'SUBMIT_SCORE'; matchType: MatchType; matchId: number; games: Array<{ scoreA: number; scoreB: number }> }
  | { type: 'SET_TESTING_MODE'; enabled: boolean }
  // Bracket
  | { type: 'GENERATE_BRACKET' }
  | { type: 'AUTO_GENERATE_BRACKET' }
  // History
  | { type: 'UNDO_LAST' }
  | { type: 'CLEAR_HISTORY' }
  // Confetti
  | { type: 'SET_CONFETTI_SHOWN' }
  | { type: 'CLEAR_CONFETTI_SHOWN' }
  // Toast
  | { type: 'SHOW_TOAST'; text: string }
  | { type: 'CLEAR_TOAST'; id: number }
  // WS sync
  | { type: 'APPLY_REMOTE_STATE'; wireState: WireState }

// ─── Reducer ─────────────────────────────────────────

export function reducer(state: TournamentState, action: Action): TournamentState {
  switch (action.type) {

    // ── Nav ──────────────────────────────────────────
    case 'SET_PAGE':
      return { ...state, activePage: action.page }

    case 'SET_RR_GROUP':
      return { ...state, curRRGroup: action.gi }

    // ── Session ──────────────────────────────────────
    case 'SET_TOURNAMENT_ID':
      return { ...state, tournamentId: action.id }

    case 'SET_ROLE':
      return { ...state, role: action.role }

    case 'LOAD_TOURNAMENT_STATE':
      // Load an in-memory state snapshot (e.g. a copied tournament).
      return action.state

    case 'RESET_TOURNAMENT':
      // Return to a fresh home state. Server-backed tournaments reload from the API.
      return { ...initialState }

    case 'SET_WS_STATUS':
      return { ...state, wsStatus: action.status, wsStatusText: action.text }

    case 'SET_PRESENCE':
      return { ...state, presenceCount: action.count }

    case 'SET_TOURNAMENT_NAME':
      return { ...state, tournamentName: action.name }

    // ── Setup ────────────────────────────────────────
    case 'SET_TTYPE': {
      if (action.value === state.tType) return state
      // Singles formats are one player per team: rebuild teams from the roster.
      if (action.value === 'singles' && state.players.length) {
        let tid = state._tid
        const teams = state.players.map(p => teamFromRoster(tid++, '', [p]))
        return { ...state, tType: action.value, teams, _tid: tid }
      }
      // Moving from singles to doubles: one-player teams no longer make sense.
      // Clear them (players stay registered) so they can be paired up.
      if (action.value === 'doubles' && state.teams.length && state.teams.every(t => t.players.length === 1)) {
        return { ...state, tType: action.value, teams: [] }
      }
      return { ...state, tType: action.value }
    }

    case 'SET_BMETHOD':
      return { ...state, bMethod: action.value }

    case 'ADJ_SETTING': {
      const c = S_CONSTRAINTS[action.key as string] ?? { min: 1, max: 99 }
      let v = (state.settings[action.key] as number) + action.delta
      v = Math.max(c.min, Math.min(c.max, v))
      if (ODD_ONLY.includes(action.key as string) && v % 2 === 0) v += action.delta > 0 ? 1 : -1
      v = Math.max(c.min, Math.min(c.max, v))
      return { ...state, settings: { ...state.settings, [action.key]: v } }
    }

    case 'SET_SETTING':
      return { ...state, settings: { ...state.settings, [action.key]: action.value } }

    case 'ADJ_STAGE_SETTING': {
      const current = state.settings.scoringByStage?.[action.stage] ?? DEFAULT_STAGE_SCORING
      const winScore = Math.max(1, Math.min(99, current.winScore + action.delta))
      return {
        ...state,
        settings: {
          ...state.settings,
          scoringByStage: {
            ...state.settings.scoringByStage,
            [action.stage]: { ...current, winScore },
          },
        },
      }
    }

    case 'SET_STAGE_SETTING': {
      const current = state.settings.scoringByStage?.[action.stage] ?? DEFAULT_STAGE_SCORING
      const value = action.key === 'winScore'
        ? Math.max(1, Math.min(99, Number(action.value) || 1))
        : Boolean(action.value)
      return {
        ...state,
        settings: {
          ...state.settings,
          scoringByStage: {
            ...state.settings.scoringByStage,
            [action.stage]: { ...current, [action.key]: value },
          },
        },
      }
    }

    // ── Teams ────────────────────────────────────────
    case 'ADD_TEAM':
      return { ...state, teams: [...state.teams, action.team], _tid: state._tid + 1 }

    case 'EDIT_TEAM':
      return reconcileGroups({
        ...state,
        teams: state.teams.map(t => t.id === action.team.id ? action.team : t),
      })

    case 'REMOVE_TEAM':
      return reconcileGroups({
        ...state,
        teams: state.teams.filter(t => t.id !== action.id),
      })

    case 'CREATE_TEAM': {
      const ids = [...new Set(action.playerIds)]
      const members = ids
        .map(id => state.players.find(p => p.id === id))
        .filter((p): p is RosterPlayer => Boolean(p))
      const assigned = new Set(
        state.teams.flatMap(t => t.players.map(p => p.playerId)).filter((id): id is number => id != null)
      )
      if (!members.length || members.length !== ids.length) return state
      if (members.some(p => assigned.has(p.id))) return state
      const team = teamFromRoster(state._tid, action.name ?? '', members)
      return { ...state, teams: [...state.teams, team], _tid: state._tid + 1 }
    }

    case 'UNASSIGN_PLAYER': {
      const teams = state.teams.flatMap(t => {
        if (t.id !== action.teamId) return [t]
        const tp = t.players.filter(p => p.playerId !== action.playerId)
        if (!tp.length) return []
        const wasAuto = t.name === t.players.map(p => p.name).join(' / ')
        return [{
          ...t,
          name: wasAuto ? tp.map(p => p.name).join(' / ') : t.name,
          players: tp,
          avgSkill: avgSkillOf(tp),
        }]
      })
      return reconcileGroups({ ...state, teams })
    }

    case 'RANDOMIZE_TEAMS': {
      if (!state.players.length) return state
      const shuffled = [...state.players].sort(() => Math.random() - 0.5)
      const perTeam = state.tType === 'doubles' ? 2 : 1
      // Leave a single leftover player unassigned instead of making a 1-player doubles team.
      const limit = state.tType === 'doubles' ? shuffled.length - (shuffled.length % 2) : shuffled.length
      let tid = state._tid
      const teams: Team[] = []
      for (let i = 0; i < limit; i += perTeam) {
        teams.push(teamFromRoster(tid++, '', shuffled.slice(i, i + perTeam)))
      }
      return reconcileGroups({ ...state, teams, _tid: tid })
    }

    case 'CLEAR_TEAMS':
      return reconcileGroups({ ...state, teams: [] })

    // ── Players ──────────────────────────────────────
    case 'ADD_PLAYER': {
      const name = action.name.trim()
      if (!name) return state
      const player: RosterPlayer = { id: state._pid, name, skill: action.skill }
      const players = [...state.players, player]
      // In singles every player is immediately their own team.
      if (state.tType === 'singles') {
        const team = teamFromRoster(state._tid, '', [player])
        return {
          ...state, players, teams: [...state.teams, team],
          _pid: state._pid + 1, _tid: state._tid + 1,
        }
      }
      return { ...state, players, _pid: state._pid + 1 }
    }

    case 'EDIT_PLAYER': {
      const name = action.name.trim()
      if (!name) return state
      const old = state.players.find(p => p.id === action.id)
      if (!old) return state
      const players = state.players.map(p =>
        p.id === action.id ? { ...p, name, skill: action.skill } : p
      )
      const teams = state.teams.map(t => {
        if (!t.players.some(p => p.playerId === action.id)) return t
        const tp = t.players.map(p =>
          p.playerId === action.id ? { ...p, name, skill: action.skill } : p
        )
        const wasAuto = t.name === old.name || t.name === t.players.map(p => p.name).join(' / ')
        return {
          ...t,
          name: wasAuto ? tp.map(p => p.name).join(' / ') : t.name,
          players: tp,
          avgSkill: avgSkillOf(tp),
        }
      })
      return { ...state, players, teams }
    }

    case 'REMOVE_PLAYER': {
      const players = state.players.filter(p => p.id !== action.id)
      const teams = state.teams.flatMap(t => {
        if (!t.players.some(p => p.playerId === action.id)) return [t]
        const tp = t.players.filter(p => p.playerId !== action.id)
        if (!tp.length) return []
        const wasAuto = t.name === t.players.map(p => p.name).join(' / ')
        return [{
          ...t,
          name: wasAuto ? tp.map(p => p.name).join(' / ') : t.name,
          players: tp,
          avgSkill: avgSkillOf(tp),
        }]
      })
      return reconcileGroups({ ...state, players, teams })
    }

    case 'LOAD_SAMPLE_TEAMS': {
      const samples = [
        { tn: 'The Picklers',    p1: 'Alex Rivera',    s1: 5, p2: 'Sam Torres',     s2: 4 },
        { tn: 'Dink Dynasty',    p1: 'Jordan Lee',     s1: 4, p2: 'Morgan Kim',     s2: 4 },
        { tn: 'Net Dominators',  p1: 'Casey Patel',    s1: 4, p2: 'Riley Chen',     s2: 3 },
        { tn: 'Spin Doctors',    p1: 'Drew Martinez',  s1: 3, p2: 'Quinn Nguyen',   s2: 3 },
        { tn: 'Drop Shot Duo',   p1: 'Avery Johnson',  s1: 3, p2: 'Sage Williams',  s2: 3 },
        { tn: 'Kitchen Kings',   p1: 'Blake Thompson', s1: 2, p2: 'Reese Davis',    s2: 3 },
        { tn: 'Serve & Protect', p1: 'Taylor Brown',   s1: 2, p2: 'Jamie Wilson',   s2: 2 },
        { tn: 'The Bangers',     p1: 'Charlie Moore',  s1: 2, p2: 'Finley Taylor',  s2: 2 },
      ]
      return loadSampleTeams(state, samples)
    }

    case 'LOAD_SAMPLE_TEAMS_16': {
      const samples = [
        { tn: 'The Picklers',      p1: 'Alex Rivera',    s1: 5, p2: 'Sam Torres',     s2: 5 },
        { tn: 'Dink Dynasty',      p1: 'Jordan Lee',     s1: 5, p2: 'Morgan Kim',     s2: 4 },
        { tn: 'Net Dominators',    p1: 'Casey Patel',    s1: 4, p2: 'Riley Chen',     s2: 4 },
        { tn: 'Spin Doctors',      p1: 'Drew Martinez',  s1: 4, p2: 'Quinn Nguyen',   s2: 4 },
        { tn: 'Drop Shot Duo',     p1: 'Avery Johnson',  s1: 4, p2: 'Sage Williams',  s2: 3 },
        { tn: 'Kitchen Kings',     p1: 'Blake Thompson', s1: 3, p2: 'Reese Davis',    s2: 3 },
        { tn: 'Serve & Protect',   p1: 'Taylor Brown',   s1: 3, p2: 'Jamie Wilson',   s2: 3 },
        { tn: 'The Bangers',       p1: 'Charlie Moore',  s1: 3, p2: 'Finley Taylor',  s2: 3 },
        { tn: 'Lob Squad',         p1: 'Dana Scott',     s1: 3, p2: 'Parker Hayes',   s2: 3 },
        { tn: 'Third Kitchen',     p1: 'Robin Ellis',    s1: 3, p2: 'Skylar Brooks',  s2: 2 },
        { tn: 'Poach Masters',     p1: 'Lane Foster',    s1: 2, p2: 'Peyton Reed',    s2: 3 },
        { tn: 'Reset & Rip',       p1: 'Elliot Carr',    s1: 2, p2: 'Harley Stone',   s2: 2 },
        { tn: 'Fault Finders',     p1: 'Addison Hunt',   s1: 2, p2: 'Emery Nash',     s2: 2 },
        { tn: 'Erne Experts',      p1: 'Dallas Cross',   s1: 2, p2: 'Avon Paige',     s2: 2 },
        { tn: 'Backhand Bandits',  p1: 'Kendall Fox',    s1: 2, p2: 'Remy Holt',      s2: 2 },
        { tn: 'Soft Game Gang',    p1: 'Sloane Perry',   s1: 1, p2: 'Winter Cole',    s2: 2 },
      ]
      return loadSampleTeams(state, samples)
    }

    case 'LOAD_SAMPLE_TEAMS_32': {
      const samples = [
        { tn: 'The Picklers',      p1: 'Alex Rivera',    s1: 5, p2: 'Sam Torres',     s2: 5 },
        { tn: 'Dink Dynasty',      p1: 'Jordan Lee',     s1: 5, p2: 'Morgan Kim',     s2: 5 },
        { tn: 'Net Dominators',    p1: 'Casey Patel',    s1: 5, p2: 'Riley Chen',     s2: 4 },
        { tn: 'Spin Doctors',      p1: 'Drew Martinez',  s1: 4, p2: 'Quinn Nguyen',   s2: 4 },
        { tn: 'Drop Shot Duo',     p1: 'Avery Johnson',  s1: 4, p2: 'Sage Williams',  s2: 4 },
        { tn: 'Kitchen Kings',     p1: 'Blake Thompson', s1: 4, p2: 'Reese Davis',    s2: 4 },
        { tn: 'Serve & Protect',   p1: 'Taylor Brown',   s1: 4, p2: 'Jamie Wilson',   s2: 3 },
        { tn: 'The Bangers',       p1: 'Charlie Moore',  s1: 4, p2: 'Finley Taylor',  s2: 3 },
        { tn: 'Lob Squad',         p1: 'Dana Scott',     s1: 3, p2: 'Parker Hayes',   s2: 3 },
        { tn: 'Third Kitchen',     p1: 'Robin Ellis',    s1: 3, p2: 'Skylar Brooks',  s2: 3 },
        { tn: 'Poach Masters',     p1: 'Lane Foster',    s1: 3, p2: 'Peyton Reed',    s2: 3 },
        { tn: 'Reset & Rip',       p1: 'Elliot Carr',    s1: 3, p2: 'Harley Stone',   s2: 3 },
        { tn: 'Fault Finders',     p1: 'Addison Hunt',   s1: 3, p2: 'Emery Nash',     s2: 3 },
        { tn: 'Erne Experts',      p1: 'Dallas Cross',   s1: 3, p2: 'Avon Paige',     s2: 2 },
        { tn: 'Backhand Bandits',  p1: 'Kendall Fox',    s1: 3, p2: 'Remy Holt',      s2: 2 },
        { tn: 'Soft Game Gang',    p1: 'Sloane Perry',   s1: 3, p2: 'Winter Cole',    s2: 2 },
        { tn: 'Cross Court Crew',  p1: 'Baylor Price',   s1: 2, p2: 'Camden Diaz',    s2: 3 },
        { tn: 'No Man\'s Land',    p1: 'Tatum Walsh',    s1: 2, p2: 'Sawyer Flynn',   s2: 2 },
        { tn: 'Flick & Run',       p1: 'Rowan Marsh',    s1: 2, p2: 'Oakley Dunn',    s2: 2 },
        { tn: 'Paddle Pros',       p1: 'Soren Webb',     s1: 2, p2: 'Leighton Gray',  s2: 2 },
        { tn: 'Transition Zone',   p1: 'Marlow Reid',    s1: 2, p2: 'Zephyr Cole',    s2: 2 },
        { tn: 'The Dinksters',     p1: 'Caden Voss',     s1: 2, p2: 'Nolan Pierce',   s2: 2 },
        { tn: 'Court Jesters',     p1: 'Ainsley Knox',   s1: 2, p2: 'Ryder Moss',     s2: 2 },
        { tn: 'Angle Grinders',    p1: 'Emerson Frey',   s1: 2, p2: 'Sterling Hale',  s2: 2 },
        { tn: 'Dink or Swim',      p1: 'Quincy Ash',     s1: 1, p2: 'Wren Daley',     s2: 2 },
        { tn: 'The Side Outs',     p1: 'Hollis Vance',   s1: 1, p2: 'Indie Rowe',     s2: 2 },
        { tn: 'Smash Bros',        p1: 'Beckett Lane',   s1: 1, p2: 'Easton Crow',    s2: 2 },
        { tn: 'Out of Bounds',     p1: 'Harlow Penn',    s1: 1, p2: 'Finch Blair',    s2: 1 },
        { tn: 'Power Drives',      p1: 'Keaton Marsh',   s1: 1, p2: 'Arden Reeves',   s2: 1 },
        { tn: 'Paddle Smashers',   p1: 'Colby Yates',    s1: 1, p2: 'Shiloh Bauer',   s2: 1 },
        { tn: 'Wild Cards',        p1: 'Phoenix Stark',  s1: 1, p2: 'Ember Quinn',    s2: 1 },
        { tn: 'First Timers',      p1: 'River Stone',    s1: 1, p2: 'Willa Dean',     s2: 1 },
      ]
      return loadSampleTeams(state, samples)
    }

    // ── Groups ───────────────────────────────────────
    case 'ASSIGN_GROUPS': {
      const n = state.settings.numGroups
      const groups = Array.from({ length: n }, (_, i) => ({
        id: i, name: 'Group ' + String.fromCharCode(65 + i), teams: [] as Team[],
      }))
      if (state.bMethod === 'skill') {
        const sorted = [...state.teams].sort((a, b) => (b.avgSkill || 0) - (a.avgSkill || 0))
        let dir = 1, gi = 0
        sorted.forEach(t => {
          groups[gi].teams.push(t)
          gi += dir
          if (gi >= n) { gi = n - 1; dir = -1 }
          else if (gi < 0) { gi = 0; dir = 1 }
        })
      } else if (state.bMethod === 'random') {
        [...state.teams].sort(() => Math.random() - 0.5).forEach((t, i) => groups[i % n].teams.push(t))
      } else {
        state.teams.forEach((t, i) => groups[i % n].teams.push(t))
      }
      return { ...state, groups }
    }

    case 'SYNC_GROUPS': {
      // Add every team that is missing from the groups to the currently
      // smallest group. Existing placements are left untouched.
      const base = reconcileGroups(state)
      if (!base.groups.length) return base
      const assigned = new Set(base.groups.flatMap(g => g.teams.map(t => t.id)))
      const missing = base.teams.filter(t => !assigned.has(t.id))
      if (!missing.length) return base
      const groups = base.groups.map(g => ({ ...g, teams: [...g.teams] }))
      missing.forEach(t => {
        let target = groups[0]
        for (const g of groups) {
          if (g.teams.length < target.teams.length) target = g
        }
        target.teams.push(t)
      })
      return { ...base, groups }
    }

    case 'SET_GROUP_COUNT': {
      const c = S_CONSTRAINTS.numGroups
      const n = Math.max(c.min, Math.min(c.max, action.count))
      if (!state.groups.length) {
        // No groups yet — just update the setting used when groups are created.
        return n === state.settings.numGroups
          ? state
          : { ...state, settings: { ...state.settings, numGroups: n } }
      }
      if (n === state.settings.numGroups && state.groups.length === n) return state

      // Keep existing team placements; move teams from removed groups into
      // the remaining groups so none are lost.
      const next = Array.from({ length: n }, (_, i) => {
        const old = state.groups[i]
        return {
          id: i,
          name: 'Group ' + String.fromCharCode(65 + i),
          teams: old ? [...old.teams] : [] as Team[],
        }
      })
      state.groups.slice(n).flatMap(g => g.teams).forEach((t, i) => {
        next[i % n].teams.push(t)
      })

      return reconcileGroups({
        ...state,
        settings: { ...state.settings, numGroups: n },
        groups: next,
      })
    }

    case 'MOVE_TEAM': {
      const groups = state.groups.map(g => ({ ...g, teams: [...g.teams] }))
      if (action.fromGroupId !== null) {
        const src = groups.find(g => g.id === action.fromGroupId)
        if (src) src.teams = src.teams.filter(t => t.id !== action.teamId)
      }
      const team = state.teams.find(t => t.id === action.teamId)
      if (team && action.toGroupId !== null) {
        const dest = groups.find(g => g.id === action.toGroupId)
        if (dest && !dest.teams.find(t => t.id === action.teamId)) dest.teams.push(team)
      }
      return { ...state, groups }
    }

    // ── Courts ───────────────────────────────────────
    case 'ADD_COURT': {
      const court = { id: state._cid, name: action.name }
      const next: TournamentState = { ...state, courts: [...state.courts, court], _cid: state._cid + 1 }
      // Spread waiting matches across the new court as well.
      return { ...next, schedule: rebuildCourtSchedule(next) }
    }

    case 'REMOVE_COURT': {
      const courts = state.courts.filter(c => c.id !== action.id)
      const schedule: Record<number, ScheduleEntry> = {}
      for (const mid in state.schedule) {
        const entry = state.schedule[Number(mid)]
        if (entry.courtId !== action.id) schedule[Number(mid)] = entry
      }
      const next: TournamentState = { ...state, courts, schedule }
      return { ...next, schedule: rebuildCourtSchedule(next) }
    }

    case 'AUTO_SCHEDULE': {
      const next: TournamentState = {
        ...state,
        settings: { ...state.settings, startTime: action.startTime },
      }
      return { ...next, schedule: rebuildCourtSchedule(next) }
    }

    case 'ASSIGN_COURT': {
      return {
        ...state,
        schedule: { ...state.schedule, [action.matchId]: { courtId: action.courtId, time: action.time } },
      }
    }

    // ── Round Robin ──────────────────────────────────
    case 'START_RR': {
      // Always build fixtures from the current team list. Group entries can
      // hold stale copies after edits, removals, or re-randomizing.
      const base = reconcileGroups(state)
      const rrMatches: Record<string, Match[]> = {}
      let mid = base._mid
      base.groups.forEach((g, gi) => {
        const ms: Match[] = []
        for (let a = 0; a < g.teams.length; a++) {
          for (let b = a + 1; b < g.teams.length; b++) {
            ms.push({ id: mid++, teamA: g.teams[a], teamB: g.teams[b], games: [], winner: null, status: 'pending' })
          }
        }
        rrMatches[gi] = ms
      })
      // Drop court assignments that belonged to a previous round-robin set.
      const schedule = { ...state.schedule }
      Object.values(state.rrMatches).flat().forEach(m => { delete schedule[m.id] })
      const next: TournamentState = { ...base, rrMatches, schedule, _mid: mid, activePage: 'roundrobin' }
      return { ...next, schedule: fillCourtAssignments(next) }
    }

    // ── Score ────────────────────────────────────────
    case 'SUBMIT_SCORE': {
      const { matchType, matchId, games } = action
      const target = findMatch(state, matchType, matchId)
      const scoring = target
        ? scoringForMatch(target, state.settings, state.bracketRounds.length)
        : scoringForStage(state.settings, 'group')
      const wn = Math.ceil(
        (matchType === 'rr'
          ? state.settings.groupStageBestOf
          : (target?.bestOf ?? state.settings.sfBestOf)
        ) / 2
      )
      let wA = 0, wB = 0
      const trimmed: typeof games = []
      for (const g of games) {
        const w = gameWin(g.scoreA, g.scoreB, scoring.winScore, scoring.winBy2)
        if (w === 0) wA++; if (w === 1) wB++
        trimmed.push(g)
        if (wA >= wn || wB >= wn) break
      }

      const applyToMatch = (m: Match): Match => {
        if (m.id !== matchId) return m
        const snapshot = JSON.stringify({ games: m.games, winner: m.winner ? { id: (m.winner as Team).id } : null, status: m.status })
        const aName = (m.teamA as Team | null)?.name ?? 'TBD'
        const bName = (m.teamB as Team | null)?.name ?? 'TBD'
        let winner = m.winner, loser = m.loser, status = m.status
        // A match can only be completed when the winning side is actually known
        // (bracket slots can still be TBD while the previous round is open).
        if (wA >= wn && m.teamA) { winner = m.teamA; loser = m.teamB; status = 'done' }
        else if (wB >= wn && m.teamB) { winner = m.teamB; loser = m.teamA; status = 'done' }
        else { winner = null; loser = null; status = trimmed.length > 0 ? 'live' : 'pending' }
        const desc = status === 'done' && winner
          ? `${(winner as Team).name} def. ${(winner as Team).id === (m.teamA as Team)?.id ? bName : aName} (${trimmed.map(g => g.scoreA + '-' + g.scoreB).join(', ')})`
          : `Score updated: ${aName} vs ${bName}`
        const entry: HistoryEntry = { ts: Date.now(), desc, ctx: { type: matchType, matchId, snapshot } }
        return { ...m, games: trimmed, winner, loser, status, _historyEntry: entry } as Match & { _historyEntry: HistoryEntry }
      }

      if (matchType === 'rr') {
        const newRR: Record<string, Match[]> = {}
        for (const gi in state.rrMatches) newRR[gi] = state.rrMatches[gi].map(applyToMatch)
        const updated = Object.values(newRR).flat().find(m => m.id === matchId)
        const entry = (updated as Match & { _historyEntry?: HistoryEntry })?._historyEntry
        // clean up internal marker
        for (const gi in newRR) newRR[gi] = newRR[gi].map(m => { const { _historyEntry: _, ...rest } = m as Match & { _historyEntry?: HistoryEntry }; return rest })
        const scored = autoGenerateBracket({
          ...state,
          rrMatches: newRR,
          history: entry ? [...state.history, entry] : state.history,
        })
        // The finished game frees its court; pick up the next waiting match.
        return { ...scored, schedule: fillCourtAssignments(scored) }
      } else {
        // Bracket: apply score then advance winner
        let bracketMatches = state.bracketMatches.map(applyToMatch)
        let thirdPlaceMatch = state.thirdPlaceMatch
        const scored = bracketMatches.find(m => m.id === matchId)
        const entry = (scored as Match & { _historyEntry?: HistoryEntry })?._historyEntry
        bracketMatches = bracketMatches.map(m => { const { _historyEntry: _, ...rest } = m as Match & { _historyEntry?: HistoryEntry }; return rest })
        if (thirdPlaceMatch?.id === matchId) {
          thirdPlaceMatch = applyToMatch(thirdPlaceMatch)
          const { _historyEntry: _, ...rest } = thirdPlaceMatch as Match & { _historyEntry?: HistoryEntry }
          thirdPlaceMatch = rest
        }
        // Advance winner
        if (scored?.winner) {
          const loser = (scored.winner as Team).id === (scored.teamA as Team)?.id ? scored.teamB : scored.teamA
          bracketMatches = bracketMatches.map(m => {
            if (!m.feedFrom) return m
            const nm = { ...m }
            if (m.feedFrom[0] === matchId && !nm.teamA) nm.teamA = scored.winner
            else if (m.feedFrom[1] === matchId && !nm.teamB) nm.teamB = scored.winner
            return nm
          })
          if (thirdPlaceMatch?.feedLoserFrom && loser && !(loser as { isBye?: boolean }).isBye) {
            const tp = { ...thirdPlaceMatch }
            if (tp.feedLoserFrom![0] === matchId && !tp.teamA) tp.teamA = loser
            else if (tp.feedLoserFrom![1] === matchId && !tp.teamB) tp.teamB = loser
            thirdPlaceMatch = tp
            // Keep bracketMatches in sync so serialization preserves the updated teams
            bracketMatches = bracketMatches.map(m => m.id === tp.id ? tp : m)
          }
        }
        const bracketRounds = rebuildBracketRounds(bracketMatches)
        const next: TournamentState = {
          ...state, bracketMatches, bracketRounds, thirdPlaceMatch,
          history: entry ? [...state.history, entry] : state.history,
        }
        // A result can make the next bracket round playable — give it a court.
        return { ...next, schedule: fillCourtAssignments(next) }
      }
    }

    // ── Bracket ──────────────────────────────────────
    case 'GENERATE_BRACKET':
      return generateBracketState(state, true)

    case 'AUTO_GENERATE_BRACKET':
      return autoGenerateBracket(state)

    // ── History ──────────────────────────────────────
    case 'UNDO_LAST': {
      if (!state.history.length) return state
      const history = [...state.history]
      const last = history.pop()!
      const { type, matchId, snapshot } = last.ctx
      const prev = JSON.parse(snapshot) as { games: Match['games']; winner: { id: number } | null; status: Match['status'] }

      const restoreMatch = (m: Match): Match => {
        if (m.id !== matchId) return m
        const winner = prev.winner
          ? ((m.teamA as Team)?.id === prev.winner.id ? m.teamA : m.teamB)
          : null
        return { ...m, games: prev.games, status: prev.status, winner }
      }

      if (type === 'rr') {
        const newRR: Record<string, Match[]> = {}
        for (const gi in state.rrMatches) newRR[gi] = state.rrMatches[gi].map(restoreMatch)
        return { ...state, rrMatches: newRR, history }
      } else {
        let bracketMatches = state.bracketMatches.map(restoreMatch)
        // Clear downstream slots fed from undone match
        bracketMatches = bracketMatches.map(m => {
          if (!m.feedFrom) return m
          const nm = { ...m }
          if (m.feedFrom[0] === matchId) nm.teamA = null
          if (m.feedFrom[1] === matchId) nm.teamB = null
          return nm
        })
        let thirdPlaceMatch = state.thirdPlaceMatch?.id === matchId
          ? restoreMatch(state.thirdPlaceMatch!)
          : state.thirdPlaceMatch
        // A semi-final feeds the 3rd-place match with its loser — clear that
        // slot too, otherwise the bracket shows a team that never lost.
        if (thirdPlaceMatch && thirdPlaceMatch.id !== matchId && thirdPlaceMatch.feedLoserFrom) {
          const tp = { ...thirdPlaceMatch }
          const feeds = tp.feedLoserFrom as [number, number]
          let tpChanged = false
          if (feeds[0] === matchId) { tp.teamA = null; tpChanged = true }
          if (feeds[1] === matchId) { tp.teamB = null; tpChanged = true }
          if (tpChanged) {
            thirdPlaceMatch = tp
            bracketMatches = bracketMatches.map(m => m.id === tp.id ? { ...m, teamA: tp.teamA, teamB: tp.teamB } : m)
          }
        }
        // Rounds hold the match objects the bracket renders, so rebuild them
        // after restoring scores (otherwise the UI keeps the undone result).
        const bracketRounds = rebuildBracketRounds(bracketMatches)
        return { ...state, bracketMatches, bracketRounds, thirdPlaceMatch, history }
      }
    }

    case 'CLEAR_HISTORY':
      return { ...state, history: [] }

    // ── Confetti ─────────────────────────────────────
    case 'SET_CONFETTI_SHOWN':
      return { ...state, confettiShown: true }

    case 'CLEAR_CONFETTI_SHOWN':
      return { ...state, confettiShown: false }

    // ── Toast ────────────────────────────────────────
    case 'SHOW_TOAST':
      return { ...state, toast: { text: action.text, id: Date.now() } }

    case 'CLEAR_TOAST':
      return state.toast?.id === action.id ? { ...state, toast: null } : state

    // ── Testing mode ─────────────────────────────────
    case 'SET_TESTING_MODE':
      return { ...state, testingMode: action.enabled }

    // ── WS sync ──────────────────────────────────────
    case 'APPLY_REMOTE_STATE':
      return hydrateState(state, action.wireState)

    default:
      return state
  }
}

// ─── Helpers ─────────────────────────────────────────

function avgSkillOf(players: Array<{ skill: number }>): number {
  const skills = players.map(p => p.skill).filter(s => s > 0)
  return skills.length ? skills.reduce((a, b) => a + b, 0) / skills.length : 0
}

function teamFromRoster(id: number, name: string, roster: RosterPlayer[]): Team {
  const players = roster.map(p => ({ playerId: p.id, name: p.name, skill: p.skill }))
  return {
    id,
    name: name.trim() || roster.map(p => p.name).join(' / '),
    players,
    avgSkill: avgSkillOf(players),
  }
}

interface SampleTeam {
  tn: string
  p1: string; s1: number
  p2: string; s2: number
}

function loadSampleTeams(state: TournamentState, samples: SampleTeam[]): TournamentState {
  let tid = state._tid
  let pid = state._pid
  const players: RosterPlayer[] = []
  const teams: Team[] = []
  samples.forEach(({ tn, p1, s1, p2, s2 }) => {
    const rp1: RosterPlayer = { id: pid++, name: p1, skill: s1 }
    const rp2: RosterPlayer = { id: pid++, name: p2, skill: s2 }
    players.push(rp1, rp2)
    teams.push(teamFromRoster(tid++, tn, [rp1, rp2]))
  })
  return reconcileGroups({
    ...state,
    tType: 'doubles',
    teams: [...state.teams, ...teams],
    players: [...state.players, ...players],
    _tid: tid,
    _pid: pid,
  })
}

/**
 * Team edits, removals, and regenerations invalidate the team snapshots held
 * by groups and by every match. Refresh those references so names and skills
 * stay in sync, and drop group entries whose team no longer exists.
 */
function reconcileGroups(state: TournamentState): TournamentState {
  const byId = new Map(state.teams.map(t => [t.id, t]))
  let changed = false

  const refresh = (ref: Team | null | undefined): Team | null | undefined => {
    if (!ref) return ref
    if ((ref as { isBye?: boolean }).isBye) return ref
    const current = byId.get((ref as Team).id)
    if (!current || current === ref) return ref
    changed = true
    return current
  }

  const syncMatch = (m: Match): Match => {
    const teamA = refresh(m.teamA as Team | null)
    const teamB = refresh(m.teamB as Team | null)
    const winner = refresh(m.winner as Team | null)
    const loser = refresh(m.loser as Team | null)
    if (teamA === m.teamA && teamB === m.teamB && winner === m.winner && loser === m.loser) return m
    return { ...m, teamA, teamB, winner, loser } as Match
  }

  const groups = state.groups.length
    ? state.groups.map(g => {
      const teams = g.teams.flatMap(t => {
        const current = byId.get(t.id)
        if (!current) { changed = true; return [] }
        if (current !== t) { changed = true; return [current] }
        return [t]
      })
      return teams === g.teams ? g : { ...g, teams }
    })
    : state.groups

  let rrMatches = state.rrMatches
  let bracketMatches = state.bracketMatches
  let thirdPlaceMatch = state.thirdPlaceMatch

  if (Object.keys(state.rrMatches).length) {
    let matchesChanged = false
    const next: Record<string, Match[]> = {}
    for (const gi in state.rrMatches) {
      const synced = state.rrMatches[gi].map(syncMatch)
      if (synced.some((m, i) => m !== state.rrMatches[gi][i])) matchesChanged = true
      next[gi] = synced
    }
    if (matchesChanged) rrMatches = next
  }

  if (state.bracketMatches.length) {
    const synced = state.bracketMatches.map(syncMatch)
    if (synced.some((m, i) => m !== state.bracketMatches[i])) bracketMatches = synced
  }

  if (state.thirdPlaceMatch) {
    thirdPlaceMatch = syncMatch(state.thirdPlaceMatch)
  }

  if (!changed) return state
  // Rounds point at match objects, so refresh them when teams were renamed.
  const bracketRounds = bracketMatches !== state.bracketMatches
    ? rebuildBracketRounds(bracketMatches)
    : state.bracketRounds
  return { ...state, groups, rrMatches, bracketMatches, bracketRounds, thirdPlaceMatch }
}

function bracketSeeds(state: TournamentState): { seeds: Team[]; seedGroups: Record<number, number> } {
  const seeds: Team[] = []
  const seedGroups: Record<number, number> = {}
  state.groups.forEach((g, gi) => {
    const st = computeStandings(gi, state)
    st.slice(0, state.settings.advanceCount).forEach(s => {
      seedGroups[s.team.id] = gi
      seeds.push(s.team)
    })
  })
  return { seeds, seedGroups }
}

function generateBracketState(state: TournamentState, navigate: boolean): TournamentState {
  const { seeds, seedGroups } = bracketSeeds(state)
  if (seeds.length < 2) return state
  const padded: (Team | null)[] = [...seeds]
  while (!isPow2(padded.length)) padded.push(null)
  const { bracketMatches, bracketRounds, thirdPlaceMatch, _mid } = buildBracket(padded, state._mid, state.settings)
  const next: TournamentState = {
    ...state, bracketMatches, bracketRounds, thirdPlaceMatch, bracketSeedGroups: seedGroups,
    _mid, activePage: navigate ? 'bracket' : state.activePage, confettiShown: false,
  }
  // First-round matches are playable immediately; later rounds get a court as
  // soon as their teams are decided. Drop entries for the previous bracket.
  return { ...next, schedule: fillCourtAssignments(next, pruneSchedule(next)) }
}

function roundRobinComplete(state: TournamentState): boolean {
  if (!state.groups.length) return false
  const hasMatches = Object.values(state.rrMatches).some(ms => ms.length > 0)
  if (!hasMatches) return false
  return state.groups.every((_, gi) => (state.rrMatches[gi] ?? []).every(m => m.status === 'done'))
}

function bracketHasResults(state: TournamentState): boolean {
  return state.bracketMatches.some(m => m.games.length > 0) ||
    (state.thirdPlaceMatch?.games.length ?? 0) > 0
}

function bracketSeedIds(state: TournamentState): Set<number> {
  const ids = new Set<number>()
  state.bracketRounds[0]?.matches.forEach(m => {
    ;[m.teamA, m.teamB].forEach(t => {
      if (t && !(t as { isBye?: boolean }).isBye) ids.add((t as Team).id)
    })
  })
  return ids
}

/**
 * Once every round-robin match is done, create the bracket automatically.
 * If a bracket already exists without any played matches, refresh it when
 * the qualifying teams changed. A bracket with results is never replaced.
 */
function autoGenerateBracket(state: TournamentState): TournamentState {
  if (!roundRobinComplete(state)) return state
  const { seeds } = bracketSeeds(state)
  if (seeds.length < 2) return state
  if (state.bracketMatches.length > 0) {
    if (bracketHasResults(state)) return state
    const existing = bracketSeedIds(state)
    const sameSeeds = existing.size === seeds.length && seeds.every(t => existing.has(t.id))
    if (sameSeeds) return state
  }
  return generateBracketState(state, false)
}

function isPow2(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0
}

function findMatch(state: TournamentState, type: MatchType, id: number): Match | undefined {
  if (type === 'rr') {
    for (const gi in state.rrMatches) {
      const m = state.rrMatches[gi].find(m => m.id === id)
      if (m) return m
    }
    return undefined
  }
  return state.bracketMatches.find(m => m.id === id) ?? (state.thirdPlaceMatch?.id === id ? state.thirdPlaceMatch : undefined)
}

export function allMatchesFlat(state: TournamentState): Match[] {
  const arr: Match[] = []
  for (const gi in state.rrMatches) arr.push(...state.rrMatches[gi])
  arr.push(...state.bracketMatches.filter(m => !(m.teamA as { isBye?: boolean })?.isBye && !(m.teamB as { isBye?: boolean })?.isBye))
  return arr
}
