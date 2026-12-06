import type { Incident, StopReason } from '../api/types'
import { describeIncident, describeInterruption, formatDuration } from '../lib/format'
import { Notice } from './ui'

export function IncidentList({
  incidents,
  stopReason = 'user',
}: {
  incidents: Incident[]
  stopReason?: StopReason
}) {
  const interruption = describeInterruption(stopReason)
  return (
    <>
      {interruption && (
        <Notice tone={stopReason === 'limit' ? 'warning' : 'danger'} title="Grabación interrumpida">
          {interruption}
        </Notice>
      )}
      {incidents.length > 0 && (
        <Notice tone="warning" title="Avisos de la captura">
          <ul className="space-y-1">
            {incidents.map((incident, index) => (
              <li key={index}>
                <span className="font-mono">{formatDuration(incident.atSeconds)}</span> ·{' '}
                {describeIncident(incident)}
                {incident.detail && <span className="opacity-80"> ({incident.detail})</span>}
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </>
  )
}
