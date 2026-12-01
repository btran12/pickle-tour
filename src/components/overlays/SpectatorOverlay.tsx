import { Fragment, useState, useEffect } from 'react'
import { useTournament } from '../../context/TournamentContext'
import { computeStandings, matchScoreDisplay, gamesWon, fmtTime, gameWin, getTeamDisplayName, scoringForMatch, TIEBREAK_LEGEND, TIEBREAK_KEY } from '../../utils/scoring'
import { rndTitle } from '../../utils/bracket'
import { allMatchesFlat } from '../../context/reducer'
import type { Match, Team } from '../../types'

function useClock() {
  const [time, setTime] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setTime(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return time
}

const VIEW_MODES = ['all', 'standings', 'bracket', 'upcoming', 'results', 'rotate'] as const
type ViewMode = typeof VIEW_MODES[number]
const SECTION_MODES = ['standings', 'bracket', 'upcoming', 'results'] as const
type SectionMode = typeof SECTION_MODES[number]

const VIEW_TABS: { id: ViewMode; label: string; icon: string }[] = [
  { id: 'all', label: 'All', icon: '▦' },
  { id: 'standings', label: 'Standings', icon: '📊' },
  { id: 'bracket', label: 'Bracket', icon: '🏆' },
  { id: 'upcoming', label: 'On Court', icon: '⚡' },
  { id: 'results', label: 'Results', icon: '✅' },
  { id: 'rotate', label: 'Auto', icon: '🔄' },
]

function isViewMode(v: string | null): v is ViewMode {
  return !!v && (VIEW_MODES as readonly string[]).includes(v)
}

const VIEW_MODE_KEY = 'picklebracket.spectatorViewMode'
const ROTATE_SECS_KEY = 'picklebracket.spectatorRotateSecs'

interface Props {
  forceOpen?: boolean
  onClose?: () => void
}

export function SpectatorOverlay({ forceOpen, onClose }: Props) {
  const { state, dispatch, goHome } = useTournament()
  const now = useClock()
  const { role, tournamentId, tournamentName, bracketRounds, bracketSeedGroups, groups,
    thirdPlaceMatch, rrMatches, schedule, courts, settings } = state

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem(VIEW_MODE_KEY)
    return isViewMode(saved) ? saved : 'all'
  })
  const [rotateSecs, setRotateSecs] = useState<number>(() => {
    const saved = Number(localStorage.getItem(ROTATE_SECS_KEY))
    return Number.isFinite(saved) && saved >= 3 ? saved : 15
  })
  const [rotateIdx, setRotateIdx] = useState(0)

  useEffect(() => {
    localStorage.setItem(VIEW_MODE_KEY, viewMode)
  }, [viewMode])

  useEffect(() => {
    localStorage.setItem(ROTATE_SECS_KEY, String(rotateSecs))
  }, [rotateSecs])

  // Advance the auto-rotating view through each section on an interval.
  useEffect(() => {
    if (viewMode !== 'rotate') return
    const id = setInterval(() => {
      setRotateIdx(i => (i + 1) % SECTION_MODES.length)
    }, rotateSecs * 1000)
    return () => clearInterval(id)
  }, [viewMode, rotateSecs])

  const activeSection: SectionMode | null = viewMode === 'rotate'
    ? SECTION_MODES[rotateIdx]
    : viewMode === 'all' ? null : viewMode
  const showAll = viewMode === 'all'
  const show = (section: SectionMode) => showAll || activeSection === section

  const selectView = (mode: ViewMode) => {
    setViewMode(mode)
    if (mode === 'rotate') setRotateIdx(0)
  }

  // Show when forced (viewer role) OR when admin clicks 📺 Live
  // The 📺 button just navigates to bracket page, not this overlay in the React version
  // This overlay is primarily for viewers
  if (!forceOpen) return null

  // Build map of matchId → group info for RR matches
  const rrMatchGroupMap = new Map<number, string>()
  Object.entries(rrMatches).forEach(([gi, matches]) => {
    const groupName = groups[Number(gi)]?.name ?? `Group ${Number(gi) + 1}`
    matches.forEach(m => rrMatchGroupMap.set(m.id, groupName))
  })

  const totalBracketRounds = bracketRounds.length

  const getStageLabel = (m: Match): string => {
    if (rrMatchGroupMap.has(m.id)) return 'Round Robin'
    if (m.is3rdPlace) return '3rd Place'
    const ri = m.roundIdx ?? 0
    if (ri === totalBracketRounds - 1) return 'Final'
    if (ri === totalBracketRounds - 2) return 'Semi-Finals'
    if (ri === totalBracketRounds - 3) return 'Quarter-Finals'
    return `Round ${ri + 1}`
  }

  const fin = bracketRounds[bracketRounds.length - 1]?.matches[0]
  const champ = fin?.status === 'done' ? (fin.winner as Team | null) : null
  const runnerUp = fin?.status === 'done' ? (fin.loser as Team | null) : null
  const tp = thirdPlaceMatch
  const third = tp?.status === 'done' ? (tp.winner as Team | null) : null
  const allMatches = allMatchesFlat(state)
  const pending = allMatches.filter(m => m.status !== 'done' && m.teamA && m.teamB && !(m.teamA as Team).isBye && !(m.teamB as Team).isBye)
  const done = allMatches.filter(m => m.status === 'done' && !(m.teamA as Team)?.isBye && !(m.teamB as Team)?.isBye).slice(-4).reverse()

  const groupBadge = (team: Team | null | undefined) => {
    if (!team || team.isBye) return null
    const gi = bracketSeedGroups[team.id]
    if (gi === undefined) return null
    const g = groups[gi]
    return g ? <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 8, padding: '1px 3px', borderRadius: 2, background: 'var(--accent-dim)', color: 'var(--text3)', marginLeft: 3 }}>{g.name}</span> : null
  }

  const getBracketRoundTitle = (ri: number, matchCount: number): string => {
    return rndTitle(ri, totalBracketRounds, matchCount)
  }

  return (
    <div className="spectator-overlay open" style={{ display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div className="spectator-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 20px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="logo">Pickle<span>Bracket</span></div>
          <div>
            <div className="spectator-title" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 18, letterSpacing: 2, color: 'var(--text)' }}>{tournamentName}</div>
            <div className="spectator-date" style={{ fontSize: 11, color: 'var(--text3)' }}>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
          </div>
        </div>
        <div className="spectator-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div className="spectator-clock" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 28, letterSpacing: 2, color: 'var(--text)', lineHeight: 1 }}>
            {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="live-dot" />
            <span style={{ fontSize: 12, color: 'var(--red)', fontWeight: 700, letterSpacing: 1 }}>LIVE</span>
          </div>
          {role !== 'viewer' && (
            <button
              className="btn btn-outline btn-sm no-print"
              onClick={() => (onClose ? onClose() : dispatch({ type: 'SET_PAGE', page: 'bracket' }))}
            >✕ Close</button>
          )}
          <button className="btn btn-outline btn-sm no-print" onClick={() => { onClose?.(); goHome() }}>⌂ Home</button>
        </div>
      </div>

      {/* Viewer view options */}
      <div className="spectator-viewbar no-print">
        <span className="spectator-viewbar-label">View</span>
        <div className="spectator-viewtabs" role="tablist" aria-label="View options">
          {VIEW_TABS.map(tab => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={viewMode === tab.id}
              className={`spectator-viewtab${viewMode === tab.id ? ' active' : ''}`}
              onClick={() => selectView(tab.id)}
            >
              <span aria-hidden="true">{tab.icon}</span>
              <span>{tab.label}</span>
              {tab.id === 'rotate' && viewMode === 'rotate' && (
                <span className="spectator-viewtab-current">
                  {VIEW_TABS.find(t => t.id === activeSection)?.label}
                </span>
              )}
            </button>
          ))}
        </div>
        {viewMode === 'rotate' && (
          <label className="spectator-rotate">
            <span>Rotate every</span>
            <input
              type="number"
              min={3}
              max={600}
              value={rotateSecs}
              onChange={e => {
                const next = Math.round(Number(e.target.value))
                if (Number.isFinite(next)) setRotateSecs(Math.min(600, Math.max(3, next)))
              }}
            />
            <span>sec</span>
          </label>
        )}
      </div>

      {/* Champion banner */}
      {champ && (
        <div className="spectator-champion" style={{ background: 'var(--accent-dim)', borderBottom: '1px solid var(--border2)', padding: '10px 20px', fontSize: 14, fontWeight: 600, color: 'var(--accent)', textAlign: 'center' }}>
          🏆 {champ.name}{runnerUp ? ` · 🥈 ${runnerUp.name}` : ''}{third ? ` · 🥉 ${third.name}` : ''}
        </div>
      )}

      {/* 4-panel grid (or a single focused section) */}
      <div className={`spectator-panels${activeSection ? ' spectator-panels-single' : ''}`} style={{ gap: 1, background: 'var(--border)', overflow: 'visible' }}>

        {/* Panel 1: Standings */}
        {show('standings') && (
        <Panel title="📊 Standings" accent="var(--blue)">
          {Object.keys(rrMatches).length ? (
            <>
            <div className="spectator-standings">
              {groups.map((g, gi) => {
                const st = computeStandings(gi, state)
                return (
                  <div key={g.id} className="spectator-standings-group" style={{ border: '2px solid var(--border2)', borderRadius: 'var(--r)', padding: 12, background: 'var(--surface2)' }}>
                    <div style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: 'var(--text2)', marginBottom: 10 }}>{g.name}</div>
                    <div className="table-scroll">
                      <table className="standings-table" style={{ fontSize: 14 }}>
                        <thead>
                          <tr>
                            <th style={{ fontSize: 11 }}>#</th>
                            <th style={{ fontSize: 11 }}>Team</th>
                            <th style={{ fontSize: 11 }}>W</th>
                            <th style={{ fontSize: 11 }}>L</th>
                            <th style={{ fontSize: 11 }} title={TIEBREAK_LEGEND}>Tiebreak</th>
                          </tr>
                        </thead>
                        <tbody>
                          {st.map((s, i) => (
                            <tr key={s.team.id}>
                              <td><span className={`rank-num rank-${i + 1}`} style={{ fontSize: 14 }}>{i + 1}</span></td>
                              <td className="spectator-team-cell" style={{ fontSize: 14, fontWeight: 600 }}>{getTeamDisplayName(s.team)}</td>
                              <td style={{ color: 'var(--accent)', fontSize: 14, fontWeight: 700 }}>{s.wins}</td>
                              <td style={{ color: 'var(--red)', fontSize: 14, fontWeight: 700 }}>{s.losses}</td>
                              <td className="tiebreak-cell">{s.tiebreakReason || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="tiebreak-note">{TIEBREAK_KEY}</div>
            </>
          ) : (
            <div style={{ color: 'var(--text3)', fontSize: 15 }}>No round robin data yet</div>
          )}
        </Panel>
        )}

        {/* Panel 2: Bracket */}
        {show('bracket') && (
        <Panel title="🏆 Bracket" accent="var(--gold)">
          {bracketRounds.length ? (
            <div className="spectator-bracket-scroll">
              <div className="spectator-bracket-track" style={{ minHeight: 'auto' }}>
                {bracketRounds.map((round, ri) => (
                  <Fragment key={round.title}>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <div className="spectator-round-title" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 17, letterSpacing: 1, color: 'var(--text3)', textAlign: 'center', padding: '0 14px 8px', flexShrink: 0 }}>{getBracketRoundTitle(ri, round.matches.length)}</div>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-around' }}>
                        {round.matches.map(m => {
                          const isDone = m.status === 'done'
                          const tA = m.teamA as Team | null
                          const tB = m.teamB as Team | null
                          const winner = m.winner as Team | null
                          const scoring = scoringForMatch(m, settings, totalBracketRounds)
                          const sd = matchScoreDisplay(m, m.bestOf ?? settings.sfBestOf, scoring.winScore, scoring.winBy2)
                          const sc = schedule[m.id]
                          const court = sc ? courts.find(c => c.id === sc.courtId) : null
                          return (
                            <div key={m.id} className="spectator-bracket-match-card" style={{ margin: 6, background: 'var(--surface2)', border: `1.5px solid ${isDone ? 'var(--accent)' : 'var(--border)'}`, borderRadius: 'var(--r)', overflow: 'hidden' }}>
                              {[{ team: tA, score: sd ? String(sd.scoreA) : '' }, { team: tB, score: sd ? String(sd.scoreB) : '' }].map(({ team: t, score }, idx) => {
                                const isWin = isDone && winner?.id === t?.id
                                return (
                                  <div key={idx} style={{ padding: '8px 11px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 15, fontWeight: 600, borderBottom: idx === 0 ? '1px solid var(--border)' : undefined, background: isWin ? 'var(--accent-dim)' : undefined, color: isWin ? 'var(--accent)' : 'var(--text)', borderLeft: isWin ? '3px solid var(--accent)' : undefined }}>
                                    <span className="spectator-bracket-team">{t?.name ?? 'TBD'}</span>
                                    {sd && m.games.length > 0 && <span className="spectator-bracket-score">{score}</span>}
                                  </div>
                                )
                              })}
                              {court && (
                                <div style={{ padding: '4px 11px', display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontFamily: "'DM Mono',monospace", color: 'var(--purple)', background: 'var(--surface3)' }}>
                                  🏟 {court.name}
                                  {sc?.time && <span style={{ color: 'var(--text3)' }}>· {fmtTime(sc.time)}</span>}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                    {ri < bracketRounds.length - 1 && (
                      <div key={`conn-${ri}`} className="bracket-connector-col">
                        {Array.from({ length: bracketRounds[ri + 1].matches.length }, (_, ci) => (
                          <div key={ci} className="bc-group"><div className="bc-top-half" /><div className="bc-bottom-half" /></div>
                        ))}
                      </div>
                    )}
                  </Fragment>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ color: 'var(--text3)', fontSize: 15 }}>Bracket not generated yet</div>
          )}
        </Panel>
        )}

        {/* Panel 3: Upcoming */}
        {show('upcoming') && (
        <Panel title="⚡ On Court / Upcoming" accent="var(--accent)">
          {pending.length ? (
            pending.map(m => {
              const sc = schedule[m.id]
              const court = sc ? courts.find(c => c.id === sc.courtId) : null
              const tA = m.teamA as Team
              const tB = m.teamB as Team
              const stageLabel = getStageLabel(m)
              const isRR = rrMatchGroupMap.has(m.id)
              const groupName = rrMatchGroupMap.get(m.id)
              const scoring = scoringForMatch(m, settings, totalBracketRounds)
              return (
                <div key={m.id} className="spectator-match-card" style={{ padding: '12px 14px', background: 'var(--surface2)', border: '1.5px solid var(--border)', borderRadius: 'var(--r)', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', padding: '2px 8px', borderRadius: 99, background: 'var(--accent-dim)', color: 'var(--accent)', border: '1px solid var(--border2)' }}>
                      {stageLabel}
                    </span>
                    {isRR && groupName && (
                      <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 99, background: 'var(--surface3)', color: 'var(--text2)', border: '1px solid var(--border)' }}>
                        {groupName}
                      </span>
                    )}
                    {court && <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--purple)' }}>{court.name}</span>}
                    {sc?.time && <span style={{ fontSize: 13, color: 'var(--text3)' }}>{fmtTime(sc.time)}</span>}
                    <span className={`match-status-badge status-${m.status}`}>{m.status === 'live' ? '🔴 Live' : 'Upcoming'}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ flex: 1, textAlign: 'center' }}>
                      <div className="spectator-upcoming-team" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 26, fontWeight: 700, color: 'var(--text)', lineHeight: 1.1 }}>{getTeamDisplayName(tA)}</div>
                      {m.games.length > 0 && <div className="spectator-upcoming-score" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 38, color: 'var(--accent)', lineHeight: 1 }}>{gamesWon(m, 'A', scoring.winScore, scoring.winBy2)}</div>}
                    </div>
                    <div className="spectator-vs" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 22, color: 'var(--text3)', flexShrink: 0 }}>VS</div>
                    <div style={{ flex: 1, textAlign: 'center' }}>
                      <div className="spectator-upcoming-team" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 26, fontWeight: 700, color: 'var(--text)', lineHeight: 1.1 }}>{getTeamDisplayName(tB)}</div>
                      {m.games.length > 0 && <div className="spectator-upcoming-score" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 38, color: 'var(--accent)', lineHeight: 1 }}>{gamesWon(m, 'B', scoring.winScore, scoring.winBy2)}</div>}
                    </div>
                  </div>
                </div>
              )
            })
          ) : (
            <div style={{ color: 'var(--text3)', fontSize: 15 }}>No upcoming matches</div>
          )}
        </Panel>
        )}

        {/* Panel 4: Recent Results */}
        {show('results') && (
        <Panel title="✅ Recent Results" accent="var(--text2)">
          {done.length ? (
            done.map(m => {
              const tA = m.teamA as Team
              const tB = m.teamB as Team
              const winner = m.winner as Team | null
              const bestOf = m.bestOf ?? settings.groupStageBestOf
              const isRR = rrMatchGroupMap.has(m.id)
              const groupName = rrMatchGroupMap.get(m.id)
              const stageLabel = getStageLabel(m)
              const scoring = scoringForMatch(m, settings, totalBracketRounds)

              // For single-game matches show actual point score; for multi-game show games won
              const scoreA = bestOf === 1
                ? (m.games[0]?.scoreA ?? 0)
                : gamesWon(m, 'A', scoring.winScore, scoring.winBy2)
              const scoreB = bestOf === 1
                ? (m.games[0]?.scoreB ?? 0)
                : gamesWon(m, 'B', scoring.winScore, scoring.winBy2)

              const winA = winner?.id === tA.id
              const winB = winner?.id === tB.id

              return (
                <div key={m.id} className="spectator-result-card" style={{ padding: '12px 14px', background: 'var(--surface2)', border: '1.5px solid var(--border)', borderRadius: 'var(--r)', marginBottom: 8 }}>
                  {/* Stage + group badges */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                    <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', padding: '2px 8px', borderRadius: 99, background: 'var(--accent-dim)', color: 'var(--accent)', border: '1px solid var(--border2)' }}>
                      {stageLabel}
                    </span>
                    {isRR && groupName && (
                      <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 99, background: 'var(--surface3)', color: 'var(--text2)', border: '1px solid var(--border)' }}>
                        {groupName}
                      </span>
                    )}
                  </div>

                  {/* Scoreboard: TEAM A  score — score  TEAM B (stacks per team on mobile) */}
                  <div className="spectator-result-scoreboard">
                    <div className="spectator-result-side side-a">
                      <div className="spectator-result-team" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 36, color: winA ? 'var(--accent)' : 'var(--text)', lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{getTeamDisplayName(tA)}</div>
                      <span className="spectator-result-score" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 36, lineHeight: 1, color: winA ? 'var(--accent)' : 'var(--text3)' }}>{scoreA}</span>
                    </div>
                    <span className="spectator-result-dash">–</span>
                    <div className="spectator-result-side side-b">
                      <span className="spectator-result-score" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 36, lineHeight: 1, color: winB ? 'var(--accent)' : 'var(--text3)' }}>{scoreB}</span>
                      <div className="spectator-result-team" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 36, color: winB ? 'var(--accent)' : 'var(--text)', lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{getTeamDisplayName(tB)}</div>
                    </div>
                  </div>

                  {/* Per-game scores (only for multi-game matches) */}
                  {bestOf > 1 && m.games.length > 0 && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 8, justifyContent: 'center' }}>
                      {m.games.map((g, gi) => (
                        <span key={gi} className={`game-pip ${gameWin(g.scoreA, g.scoreB, scoring.winScore, scoring.winBy2) === 0 ? 'win' : 'loss'}`}>
                          {g.scoreA}–{g.scoreB}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })
          ) : (
            <div style={{ color: 'var(--text3)', fontSize: 13 }}>No completed matches yet</div>
          )}
        </Panel>
        )}
      </div>
    </div>
  )
}

function Panel({ title, accent, children }: { title: string; accent: string; children: React.ReactNode }) {
  return (
    <div className="spectator-panel" style={{ background: 'var(--surface)', padding: 16, overflow: 'visible', display: 'flex', flexDirection: 'column', width: '100%' }}>
      <div className="spectator-panel-title" style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 16, letterSpacing: 2, color: accent, marginBottom: 10, paddingBottom: 7, borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        {title}
      </div>
      <div style={{ overflow: 'visible', wordBreak: 'break-word', overflowWrap: 'break-word' }}>
        {children}
      </div>
    </div>
  )
}
