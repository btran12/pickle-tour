import { useTournament } from '../../context/TournamentContext'
import { useConfirm } from '../../context/ConfirmContext'
import { useModal } from '../../context/ModalContext'
import { ToggleGroup } from '../shared/ToggleGroup'
import { NumControl } from '../shared/NumControl'
import { GroupCountRecommendation } from '../shared/GroupCountRecommendation'
import { DEFAULT_STAGE_SCORING } from '../../types'
import type { TournamentType, BracketMethod, Settings, StageKey } from '../../types'

export function SetupPage() {
  const { state, dispatch } = useTournament()
  const { openAddCourt } = useModal()
  const confirm = useConfirm()
  const { tournamentName, tType, bMethod, teams, players, courts, settings } = state
  const groupsLocked = Object.keys(state.rrMatches).length > 0 || state.bracketRounds.length > 0

  return (
    <div>
      <div className="section-title">Setup</div>
      <div className="section-sub">Configure your tournament</div>

      <div className="grid-2">
        <div>
          <div className="card">
            <div className="card-title">Tournament Name</div>
            <div className="form-row">
              <input
                type="text"
                value={tournamentName}
                onChange={e => dispatch({ type: 'SET_TOURNAMENT_NAME', name: e.target.value })}
                placeholder="e.g. Summer Pickleball Open"
              />
            </div>
            <div className="card-title" style={{ marginTop: 14 }}>Format</div>
            <div className="form-row">
              <label>Player Type</label>
              <ToggleGroup<TournamentType>
                options={[{ value: 'singles', label: 'Singles' }, { value: 'doubles', label: 'Doubles' }]}
                value={tType}
                disabled={groupsLocked}
                onChange={async v => {
                  if (v === 'singles' && teams.some(t => t.players.length > 1) && players.length) {
                    if (!await confirm({
                      title: 'Switch to Singles',
                      message: 'Switch to singles? Teams will be rebuilt so every player is their own team.',
                      confirmLabel: 'Switch',
                    })) return
                  }
                  dispatch({ type: 'SET_TTYPE', value: v })
                }}
              />
              {groupsLocked && <div className="setting-desc">Locked — the tournament has already started</div>}
            </div>
            <div className="form-row">
              <label>Group Assignment</label>
              <ToggleGroup<BracketMethod>
                options={[{ value: 'skill', label: 'Skill' }, { value: 'random', label: 'Random' }, { value: 'manual', label: 'Manual' }]}
                value={bMethod}
                onChange={v => dispatch({ type: 'SET_BMETHOD', value: v })}
              />
            </div>
          </div>

          <div className="card">
            <div className="card-title">Groups</div>
            <div className="setting-item">
              <div>
                <div className="setting-label">Number of Groups</div>
                {groupsLocked && <div className="setting-desc">Locked — round robin has already started</div>}
              </div>
              <NumControl settingKey="numGroups" disabled={groupsLocked} />
            </div>
            <GroupCountRecommendation disabled={groupsLocked} />
            <div className="setting-item">
              <div>
                <div className="setting-label">Teams Advancing per Group</div>
              </div>
              <NumControl settingKey="advanceCount" />
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <div className="card-title">Scoring</div>
            <div className="setting-desc" style={{ marginTop: -6, marginBottom: 8 }}>
              Each stage defaults to 11 points, win by 2.
            </div>
            <StageScoringRow
              stage="group"
              label="Group Stage"
              bestOfKey="groupStageBestOf"
              desc="Round robin and early bracket rounds"
            />
          </div>

          <div className="card">
            <div className="card-title">Bracket Scoring</div>
            <StageScoringRow stage="quarter" label="Quarter Finals" bestOfKey="quarterFinalsBestOf" />
            <StageScoringRow stage="semi" label="Semifinals" bestOfKey="sfBestOf" />
            <StageScoringRow stage="final" label="Finals" bestOfKey="finalsBestOf" />
            <StageScoringRow stage="third" label="3rd Place" bestOfKey="thirdBestOf" />
          </div>

          <div className="card">
            <div className="card-title">Courts</div>
            {courts.length === 0 ? (
              <div className="setting-desc">No courts yet — add at least one so matches can be assigned.</div>
            ) : (
              courts.map(c => (
                <div
                  key={c.id}
                  className="flex-row flex-between"
                  style={{ padding: '4px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}
                >
                  <span style={{ color: 'var(--purple)' }}>{c.name}</span>
                  <button
                    className="btn btn-ghost btn-sm no-print"
                    onClick={() => dispatch({ type: 'REMOVE_COURT', id: c.id })}
                  >✕</button>
                </div>
              ))
            )}
            <div style={{ marginTop: 10 }}>
              <button className="btn btn-outline btn-sm no-print" onClick={openAddCourt}>+ Add Court</button>
            </div>
          </div>

          <div className="card">
            <div className="card-title">Court Schedule</div>
            <div className="setting-item">
              <div>
                <div className="setting-label">Start Time</div>
                <div className="setting-desc">First wave of matches begins</div>
              </div>
              <input
                type="time"
                value={settings.startTime}
                onChange={e => dispatch({ type: 'SET_SETTING', key: 'startTime', value: e.target.value })}
              />
            </div>
            <div className="setting-item">
              <div>
                <div className="setting-label">Match Duration (min)</div>
              </div>
              <NumControl settingKey="matchDuration" />
            </div>
            <button
              className="btn btn-primary btn-sm no-print"
              style={{ marginTop: 10 }}
              disabled={courts.length === 0}
              onClick={() => dispatch({ type: 'AUTO_SCHEDULE', startTime: settings.startTime })}
            >
              ↻ Auto-Assign Courts
            </button>
            <div className="setting-desc" style={{ marginTop: 6 }}>
              Matches are assigned automatically as courts free up. Use this to rebalance all waiting matches.
            </div>
          </div>
        </div>
      </div>

      <div className="setup-footer no-print">
        <div style={{ minWidth: 0 }}>
          <div className="setting-label">Next: {players.length ? `your ${players.length} player${players.length === 1 ? '' : 's'}` : 'add your players'}</div>
          <div className="setting-desc">
            {players.length
              ? 'Review the roster, then build or randomize teams.'
              : 'Register players on the Players page — in singles each player becomes their own team.'}
          </div>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => dispatch({ type: 'SET_PAGE', page: 'players' })}
        >
          Continue to Players →
        </button>
      </div>
    </div>
  )
}

interface StageScoringRowProps {
  stage: StageKey
  label: string
  bestOfKey: keyof Settings
  desc?: string
}

function StageScoringRow({ stage, label, bestOfKey, desc }: StageScoringRowProps) {
  const { state, dispatch } = useTournament()
  const scoring = state.settings.scoringByStage?.[stage] ?? DEFAULT_STAGE_SCORING

  return (
    <div className="setting-item stage-scoring-row">
      <div>
        <div className="setting-label">{label}</div>
        {desc && <div className="setting-desc">{desc}</div>}
      </div>
      <div className="stage-scoring-controls">
        <div className="stage-control">
          <span className="stage-control-label">Best of</span>
          <NumControl settingKey={bestOfKey} />
        </div>
        <div className="stage-control">
          <span className="stage-control-label">Win score</span>
          <NumControl stage={stage} />
        </div>
        <div className="stage-control">
          <span className="stage-control-label">Win condition</span>
          <ToggleGroup<string>
            options={[{ value: 'true', label: 'Win by 2' }, { value: 'false', label: 'Exact' }]}
            value={scoring.winBy2 ? 'true' : 'false'}
            onChange={v => dispatch({
              type: 'SET_STAGE_SETTING',
              stage,
              key: 'winBy2',
              value: v === 'true',
            })}
          />
        </div>
      </div>
    </div>
  )
}
