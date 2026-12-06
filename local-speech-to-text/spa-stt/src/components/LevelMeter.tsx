import { LEVEL_HISTORY } from '../state/recorder-store'

const FLOOR_DB = -60

/** Pasa el pico a una escala de 0 a 1 en decibelios, más cercana a lo que se oye. */
function toScale(peak: number): number {
  if (peak <= 0) return 0
  return Math.min(1, Math.max(0, 1 - (20 * Math.log10(peak)) / FLOOR_DB))
}

export function LevelMeter({ levels, active }: { levels: number[]; active: boolean }) {
  const bars = [...Array<number>(LEVEL_HISTORY - levels.length).fill(0), ...levels]
  const current = Math.round(toScale(levels.at(-1) ?? 0) * 100)
  return (
    <div
      role="meter"
      aria-label="Nivel del micrófono"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={current}
      className="flex h-24 items-center gap-[2px] sm:gap-1"
    >
      {bars.map((peak, index) => (
        <span
          key={index}
          className={`min-w-0 flex-1 rounded-full ${
            !active || peak === 0 ? 'bg-line' : peak >= 0.99 ? 'bg-rec' : 'bg-accent'
          }`}
          style={{ height: `${Math.max(4, toScale(peak) * 100)}%` }}
        />
      ))}
    </div>
  )
}
