import { RecordPanel } from '../components/RecordPanel'
import { ReviewPanel } from '../components/ReviewPanel'
import { useRecorderStore } from '../state/recorder-store'

export function RecordPage() {
  const phase = useRecorderStore((state) => state.phase)
  const draft = useRecorderStore((state) => state.draft)
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">Nueva prueba</h1>
      {phase === 'review'
        ? draft && <ReviewPanel draft={draft} />
        : <RecordPanel phase={phase} />}
    </>
  )
}
