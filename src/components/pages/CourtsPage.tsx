import { useTournament } from '../../context/TournamentContext'
import { useModal } from '../../context/ModalContext'
import { courtSlots, schedulingOrder } from '../../utils/courts'
import { fmtTime, getTeamDisplayName } from '../../utils/scoring'
import type { Match, Team } from '../../types'

function teamName(team: Match['teamA']): string {
  if (!team) return 'TBD'
  if ((team as { isBye?: boolean }).isBye) return 'BYE'
  return getTeamDisplayName(team as Team)
}

export function CourtsPage() {
  const { state, dispatch } = useTournament()
  const { openAssignCourt } = useModal()
  const { courts, settings } = state
  const isAdmin = state.role === 'admin'

  const waiting = schedulingOrder(state).filter(m => {
    const a = m.teamA as Team | null
    const b = m.teamB as Team | null
    return m.status !== 'done' && a && b && !a.isBye && !b.isBye
  })

  if (!courts.length) return (
    <div>
      <div className="section-title">Courts</div>
      <div className="empty-state">
        <div className="ei">🏟</div>
        <strong>No courts added</strong>
        Add courts in Setup to assign matches
      </div>
      <div style={{ textAlign: 'center' }}>
        <button
          className="btn btn-primary btn-sm no-print"
          onClick={() => dispatch({ type: 'SET_PAGE', page: 'setup' })}
        >
          Go to Setup →
        </button>
      </div>
    </div>
  )

  return (
    <div>
      <div className="section-title">Courts</div>
      <div className="section-sub">
        {courts.length} court{courts.length !== 1 ? 's' : ''} · {waiting.length} match{waiting.length !== 1 ? 'es' : ''} waiting
      </div>

      <div className="flex-row mb12 no-print" style={{ gap: 7, flexWrap: 'wrap' }}>
        {isAdmin && (
          <button
            className="btn btn-outline btn-sm"
            onClick={() => dispatch({ type: 'AUTO_SCHEDULE', startTime: settings.startTime })}
          >
            ↻ Rebalance Courts
          </button>
        )}
        <button className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'setup' })}>
          ⚙ Manage Courts in Setup
        </button>
      </div>

      <div className="schedule-grid">
        {courts.map(c => {
          const slots = courtSlots(state, c.id)
          const active = slots.filter(s => s.match.status !== 'done')
          const current = active.find(s => s.match.status === 'live') ?? active[0] ?? null
          const upcoming = active.filter(s => s !== current)
          const doneCount = slots.length - active.length
          return (
            <div key={c.id} className="court-card">
              <div className="court-header">
                <div className="court-name">{c.name}</div>
                <span className={`court-state ${current ? (current.match.status === 'live' ? 'live' : 'busy') : 'free'}`}>
                  {current ? (current.match.status === 'live' ? '● Live' : 'Now') : 'Free'}
                </span>
              </div>

              {current ? (
                <div className="court-slot court-slot-current">
                  <div className="court-slot-time">{fmtTime(current.entry.time)} · {settings.matchDuration} min</div>
                  <div className="court-slot-match">
                    {teamName(current.match.teamA)} <span style={{ color: 'var(--text3)' }}>vs</span> {teamName(current.match.teamB)}
                  </div>
                  {isAdmin && courts.length > 1 && (
                    <div style={{ marginTop: 5 }}>
                      <button
                        className="btn btn-ghost btn-sm no-print"
                        style={{ padding: '1px 7px', fontSize: 11 }}
                        onClick={() => openAssignCourt(current.match.id)}
                      >✏ Change court</button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="court-slot empty-slot">Free — no match waiting</div>
              )}

              {upcoming.length > 0 && (
                <div className="court-queue">
                  <div className="court-queue-title">Up next</div>
                  {upcoming.map(({ match, entry }) => (
                    <div key={match.id} className="court-queue-item">
                      <span className="court-queue-time">{fmtTime(entry.time)}</span>
                      <span className="court-queue-match">
                        {teamName(match.teamA)} vs {teamName(match.teamB)}
                      </span>
                      {isAdmin && courts.length > 1 && (
                        <button
                          className="court-queue-edit no-print"
                          title="Change court"
                          onClick={() => openAssignCourt(match.id)}
                        >✏</button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {doneCount > 0 && <div className="court-done-count">{doneCount} completed</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
