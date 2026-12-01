import { Fragment, useState } from 'react'
import { useTournament } from '../../context/TournamentContext'
import { useModal } from '../../context/ModalContext'
import { MatchCard } from '../shared/MatchCard'
import { computeStandings, matchScoreDisplay, getTeamDisplayName, quickWinGames, scoringForMatch, scoringForStage, TIEBREAK_LEGEND, fmtTime } from '../../utils/scoring'
import type { Team } from '../../types'

export function BracketPage() {
  const { state, dispatch } = useTournament()
  const { openScore, openAssignCourt } = useModal()
  const { bracketRounds, bracketMatches, thirdPlaceMatch, bracketSeedGroups, groups, rrMatches, settings } = state
  // On phones the standings cards push the bracket far below the fold.
  const [showGroups, setShowGroups] = useState(() => window.innerWidth > 640)

  const fin = bracketRounds[bracketRounds.length - 1]?.matches[0]
  const champ = fin?.status === 'done' ? (fin.winner as Team | null) : null
  const runnerUp = fin?.status === 'done' ? (fin.loser as Team | null) : null
  const tp = thirdPlaceMatch
  const tpSc = tp ? state.schedule[tp.id] : undefined
  const tpCourt = tpSc ? state.courts.find(c => c.id === tpSc.courtId) : null
  const tpCanChangeCourt = state.role === 'admin' && state.courts.length > 1 && tp?.status !== 'done'
  const third = tp?.status === 'done' ? (tp.winner as Team | null) : null
  const tournamentDone = !!champ && (!tp || tp.status === 'done')

  const groupMatches = groups.flatMap((_, gi) => rrMatches[gi] ?? [])
  const groupScoring = scoringForStage(settings, 'group')
  const hasGroupStage = groups.length > 0 && groupMatches.length > 0
  const groupMatchesDone = groupMatches.filter(m => m.status === 'done').length

  const groupStageSection = hasGroupStage ? (
    <div className="group-stage mb18">
      <div className="flex-row flex-between mb8" style={{ alignItems: 'center' }}>
        <div className="card-title" style={{ margin: 0 }}>Group Stage</div>
        <div className="flex-row no-print" style={{ gap: 8, alignItems: 'center' }}>
          <span className="group-stage-progress">{groupMatchesDone}/{groupMatches.length} matches complete</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowGroups(v => !v)}>
            {showGroups ? 'Hide' : 'Show'}
          </button>
        </div>
      </div>
      {showGroups && (
        <div className="group-stage-grid">
          {groups.map((g, gi) => {
            const matches = rrMatches[gi] ?? []
            const standings = computeStandings(gi, state)
            const done = matches.filter(m => m.status === 'done').length
            return (
              <div key={g.id} className="group-stage-card">
                <div className="group-stage-head">
                  <span className="group-stage-name">{g.name}</span>
                  <span className="group-stage-progress">{done}/{matches.length}</span>
                </div>
                <div className="table-scroll">
                  <table className="group-stage-table">
                    <thead>
                      <tr><th>#</th><th>Team</th><th>W</th><th>L</th><th>PD</th><th className="tiebreak-col" title={TIEBREAK_LEGEND}>Tiebreak</th></tr>
                    </thead>
                    <tbody>
                      {standings.map((s, i) => (
                        <tr key={s.team.id} className={i < settings.advanceCount ? 'advancing' : ''}>
                          <td className="rank-num">{i + 1}</td>
                          <td>
                            {getTeamDisplayName(s.team)}
                            {i < settings.advanceCount && <span className="advance-mark" title="Advances">↑</span>}
                          </td>
                          <td>{s.wins}</td>
                          <td>{s.losses}</td>
                          <td>{s.pd >= 0 ? '+' : ''}{s.pd}</td>
                          <td className="tiebreak-cell">{s.tiebreakReason || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {matches.length > 0 && (
                  <details className="group-stage-matches">
                    <summary>Match results</summary>
                    <div className="group-stage-match-list">
                      {matches.map(m => {
                        const a = m.teamA as Team | null
                        const b = m.teamB as Team | null
                        const sd = matchScoreDisplay(m, settings.groupStageBestOf, groupScoring.winScore, groupScoring.winBy2)
                        const winA = m.status === 'done' && (m.winner as Team | null)?.id === a?.id
                        const winB = m.status === 'done' && (m.winner as Team | null)?.id === b?.id
                        return (
                          <div key={m.id} className="group-stage-match">
                            <span className={winA ? 'gsm-win' : ''}>{a ? getTeamDisplayName(a) : 'TBD'}</span>
                            <span className="gsm-score">{sd ? `${sd.scoreA}–${sd.scoreB}` : 'vs'}</span>
                            <span className={`gsm-team-b ${winB ? 'gsm-win' : ''}`}>{b ? getTeamDisplayName(b) : 'TBD'}</span>
                          </div>
                        )
                      })}
                    </div>
                  </details>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  ) : null

  if (!bracketRounds.length) return (
    <div>
      <div className="section-title">Bracket</div>
      {groupStageSection}
      <div className="empty-state">
        <div className="ei">🏆</div>
        <strong>Bracket not generated yet</strong>
        Complete round robin first
      </div>
    </div>
  )

  // Where each team finished inside its group, shown next to the group badge.
  const groupRanks = new Map<number, number>()
  groups.forEach((_, gi) => {
    computeStandings(gi, state).forEach((s, i) => groupRanks.set(s.team.id, i + 1))
  })

  const groupBadge = (team: Team | null | undefined) => {
    if (!team || team.isBye) return null
    const gi = bracketSeedGroups[team.id]
    if (gi === undefined) return null
    const g = groups[gi]
    if (!g) return null
    const rank = groupRanks.get(team.id)
    return (
      <>
        <span className="bracket-group-badge">{g.name}</span>
        {rank !== undefined && (
          <span className="bracket-group-badge bracket-rank-badge" title={`Finished #${rank} in ${g.name}`}>
            #{rank}
          </span>
        )}
      </>
    )
  }

  const getScore = (match: typeof bracketMatches[0], side: 'A' | 'B'): string => {
    const scoring = scoringForMatch(match, settings, bracketRounds.length)
    const sd = matchScoreDisplay(match, match.bestOf ?? settings.sfBestOf, scoring.winScore, scoring.winBy2)
    if (!sd) return ''
    return String(side === 'A' ? sd.scoreA : sd.scoreB)
  }

  return (
    <div>
      <div className="section-title">Bracket</div>

      {champ && (
        <div 
          style={{ 
            fontSize: 20,
            fontWeight: 600,
            marginBottom: 24,
            padding: '16px 0',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            color: 'var(--text1)'
          }}
        >
          <div style={{ fontSize: 28 }}>🏆 <span style={{ letterSpacing: 1 }}>{champ.name}</span></div>
          {runnerUp && (
            <div style={{ fontSize: 22, color: 'var(--text2)' }}>
              🥈 <span style={{ letterSpacing: 0.5 }}>{runnerUp.name}</span>
            </div>
          )}
          {third && (
            <div style={{ fontSize: 22, color: 'var(--text3)' }}>
              🥉 <span style={{ letterSpacing: 0.5 }}>{third.name}</span>
            </div>
          )}
          {tournamentDone && (
            <button
              className="btn btn-sm btn-primary no-print"
              style={{ marginTop: 8, alignSelf: 'center' }}
              onClick={() => dispatch({ type: 'SET_CONFETTI_SHOWN' })}
            >
              🎉 Celebrate!
            </button>
          )}
        </div>
      )}

      {groupStageSection}

      {/* Visual bracket */}
      <div className="bracket-wrapper">
        <div className="bracket">
          {bracketRounds.map((round, ri) => {
            const nextCount = bracketRounds[ri + 1]?.matches.length ?? 0
            return (
              <Fragment key={round.title}>
                <div className="bracket-round-col">
                  <div className="bracket-round-title">{round.title}</div>
                  <div className="bracket-round-body">
                    {round.matches.map(m => {
                      const isDone = m.status === 'done'
                      const tA = m.teamA as Team | null
                      const tB = m.teamB as Team | null
                      const winner = m.winner as Team | null
                      const isWinA = isDone && winner?.id === tA?.id
                      const isWinB = isDone && winner?.id === tB?.id
                      const hasScore = m.games.length > 0
                      const canScore = !isDone && tA && tB && !tA.isBye && !tB.isBye
                      const canOpenModal = !state.testingMode && tA && tB && !tA.isBye && !tB.isBye
                      const sc = state.schedule[m.id]
                      const court = sc ? state.courts.find(c => c.id === sc.courtId) : null
                      const canChangeCourt = state.role === 'admin' && state.courts.length > 1 && !isDone
                      
                      const handleQuickScore = (teamId: number) => {
                        if (!canScore || !state.testingMode) return
                        const winnerIsA = teamId === tA?.id
                        const scoring = scoringForMatch(m, settings, bracketRounds.length)
                        dispatch({
                          type: 'SUBMIT_SCORE',
                          matchType: 'bracket',
                          matchId: m.id,
                          games: quickWinGames(m.bestOf ?? settings.sfBestOf, scoring.winScore, winnerIsA),
                        })
                      }
                      
                      return (
                        <div key={m.id} className="bracket-match">
                          <div 
                            className={`bracket-match-inner ${isDone ? 'winner-decided' : ''}`}
                            onClick={() => canOpenModal ? openScore({ type: 'bracket', matchId: m.id }) : undefined}
                            style={canOpenModal ? { cursor: 'pointer' } : undefined}
                          >
                            <div 
                              className={`bracket-slot ${isWinA ? 'winner-slot' : ''}`}
                              onClick={(e) => {
                                if (state.testingMode && canScore) {
                                  e.stopPropagation()
                                  handleQuickScore(tA?.id ?? 0)
                                }
                              }}
                              style={state.testingMode && canScore ? { cursor: 'pointer' } : undefined}
                            >
                              {tA?.isBye ? <span style={{ color: 'var(--text3)', fontStyle: 'italic' }}>BYE</span>
                                : tA ? <span className="bracket-team-name"><span className="bracket-team-text" title={getTeamDisplayName(tA)}>{getTeamDisplayName(tA)}</span>{groupBadge(tA)}</span> : <span style={{ color: 'var(--text3)' }}>TBD</span>}
                              {hasScore && <span className="bracket-slot-score">{getScore(m, 'A')}</span>}
                            </div>
                            <div 
                              className={`bracket-slot ${isWinB ? 'winner-slot' : ''}`}
                              onClick={(e) => {
                                if (state.testingMode && canScore) {
                                  e.stopPropagation()
                                  handleQuickScore(tB?.id ?? 0)
                                }
                              }}
                              style={state.testingMode && canScore ? { cursor: 'pointer' } : undefined}
                            >
                              {tB?.isBye ? <span style={{ color: 'var(--text3)', fontStyle: 'italic' }}>BYE</span>
                                : tB ? <span className="bracket-team-name"><span className="bracket-team-text" title={getTeamDisplayName(tB)}>{getTeamDisplayName(tB)}</span>{groupBadge(tB)}</span> : <span style={{ color: 'var(--text3)' }}>TBD</span>}
                              {hasScore && <span className="bracket-slot-score">{getScore(m, 'B')}</span>}
                            </div>
                            {court && (
                              <div className="bracket-court-row">
                                <span className="bracket-court-badge">🏟 {court.name}</span>
                                {sc?.time && <span className="bracket-court-time">{fmtTime(sc.time)}</span>}
                                {canChangeCourt && (
                                  <button
                                    className="bracket-court-edit no-print"
                                    title="Change court"
                                    onClick={e => { e.stopPropagation(); openAssignCourt(m.id) }}
                                  >✏</button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {ri < bracketRounds.length - 1 && (
                  <div key={`conn-${ri}`} className="bracket-connector-col">
                    <div className="bracket-connector-header" />
                    <div className="bracket-connector-body">
                      {Array.from({ length: nextCount }, (_, ci) => (
                        <div key={ci} className="bc-group">
                          <div className="bc-top-half" />
                          <div className="bc-bottom-half" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Fragment>
            )
          })}

          {/* 3rd place */}
          {tp && (
            <>
              <div className="bracket-3p-sep" />
              <div className="bracket-round-col">
                <div className="bracket-round-title" style={{ color: 'var(--gold)' }}>🥉 3rd Place</div>
                <div className="bracket-round-body">
                  <div className="bracket-match">
                    <div 
                      className={`bracket-match-inner ${tp.status === 'done' ? 'winner-decided' : ''}`} 
                      onClick={() => tp.teamA && tp.teamB && !state.testingMode ? openScore({ type: 'bracket', matchId: tp.id }) : undefined}
                      style={{ borderColor: 'rgba(205,127,50,.5)', cursor: tp.teamA && tp.teamB && !state.testingMode ? 'pointer' : undefined }}
                    >
                      {([tp.teamA, tp.teamB] as (Team | null)[]).map((t, idx) => {
                        const isDone = tp.status === 'done'
                        const isWin = isDone && (tp.winner as Team | null)?.id === t?.id
                        const scoring = scoringForMatch(tp, settings, bracketRounds.length)
                        const score = matchScoreDisplay(tp, tp.bestOf ?? settings.thirdBestOf, scoring.winScore, scoring.winBy2)
                        
                        const handleQuickScore = () => {
                          if (isDone || !state.testingMode || !t) return
                          const winnerIsA = idx === 0
                          dispatch({
                            type: 'SUBMIT_SCORE',
                            matchType: 'bracket',
                            matchId: tp.id,
                            games: quickWinGames(tp.bestOf ?? settings.thirdBestOf, scoring.winScore, winnerIsA),
                          })
                        }
                        
                        return (
                          <div 
                            key={idx} 
                            className={`bracket-slot ${isWin ? 'winner-slot' : ''}`}
                            onClick={(e) => {
                              if (state.testingMode) {
                                e.stopPropagation()
                                handleQuickScore()
                              }
                            }}
                            style={state.testingMode && !isDone && t ? { cursor: 'pointer' } : undefined}
                          >
                            {t ? <span className="bracket-team-name"><span className="bracket-team-text" title={getTeamDisplayName(t)}>{getTeamDisplayName(t)}</span>{groupBadge(t)}</span> : <span style={{ color: 'var(--text3)' }}>TBD</span>}
                            {score && <span className="bracket-slot-score">{idx === 0 ? score.scoreA : score.scoreB}</span>}
                          </div>
                        )
                      })}
                      {tpCourt && (
                        <div className="bracket-court-row">
                          <span className="bracket-court-badge">🏟 {tpCourt.name}</span>
                          {tpSc?.time && <span className="bracket-court-time">{fmtTime(tpSc.time)}</span>}
                          {tpCanChangeCourt && (
                            <button
                              className="bracket-court-edit no-print"
                              title="Change court"
                              onClick={e => { e.stopPropagation(); openAssignCourt(tp.id) }}
                            >✏</button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
