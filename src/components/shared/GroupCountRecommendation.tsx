import { useTournament } from '../../context/TournamentContext'
import { S_CONSTRAINTS } from '../../types'
import { estimateTeamCount, recommendGroupCount } from '../../utils/groups'

interface GroupCountRecommendationProps {
  /** Hide the apply action while the tournament has started. */
  disabled?: boolean
}

/**
 * Suggests a group count for the current field size and, when it differs from
 * the configured value, offers a one-click way to apply it.
 */
export function GroupCountRecommendation({ disabled }: GroupCountRecommendationProps) {
  const { state, dispatch } = useTournament()
  const teamCount = estimateTeamCount(state.teams, state.players, state.tType)
  if (teamCount < 2) return null

  const recommended = recommendGroupCount(teamCount, S_CONSTRAINTS.numGroups.max)
  const applied = recommended === state.settings.numGroups
  const teamLabel = `${teamCount} team${teamCount === 1 ? '' : 's'}`
  const groupLabel = `${recommended} group${recommended === 1 ? '' : 's'}`

  return (
    <div className="group-recommendation">
      <span>
        {teamLabel} · recommended <strong>{groupLabel}</strong>
        {applied ? ' (current)' : ''}
      </span>
      {!applied && !disabled && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => dispatch({ type: 'SET_GROUP_COUNT', count: recommended })}
        >
          Use recommended
        </button>
      )}
    </div>
  )
}
