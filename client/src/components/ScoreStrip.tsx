import type { MatchSummary } from '../types';

interface ScoreStripProps {
  match: MatchSummary | null;
  isOffline: boolean;
  cachedAt: string | null;
}

export function ScoreStrip({ match, isOffline, cachedAt }: ScoreStripProps) {
  if (!match) {
    return (
      <article
        aria-busy="true"
        className="bg-surface-container border border-outline rounded-md p-gutter-md animate-pulse flex items-center justify-between gap-gutter-sm"
      >
        <div className="flex flex-col gap-2 w-1/2">
          <div className="h-5 w-36 bg-surface-container-high rounded" />
          <div className="h-4 w-56 bg-surface-container-high rounded" />
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="h-7 w-20 bg-surface-container-high rounded" />
          <div className="h-4 w-28 bg-surface-container-high rounded" />
        </div>
      </article>
    );
  }

  const activeInn =
    match.currentInnings === 2 && match.innings2 ? match.innings2 : match.innings1;

  const strikerLine = activeInn.currentStriker
    ? `${activeInn.currentStriker.name}* ${activeInn.currentStriker.runs} (${activeInn.currentStriker.balls})`
    : 'Innings ready';
  const nonStrikerLine = activeInn.currentNonStriker
    ? `${activeInn.currentNonStriker.name} ${activeInn.currentNonStriker.runs} (${activeInn.currentNonStriker.balls})`
    : '';
  const bowlerLine = activeInn.currentBowler
    ? `${activeInn.currentBowler.name} ${activeInn.currentBowler.overs}-${activeInn.currentBowler.maidens}-${activeInn.currentBowler.runsConceded}-${activeInn.currentBowler.wickets}`
    : '';

  const targetRuns = match.currentInnings === 2 ? match.innings1.runs + 1 : null;
  const runsNeeded = targetRuns !== null ? Math.max(0, targetRuns - activeInn.runs) : null;
  const ballsLeft = Math.max(0, match.oversLimit * 6 - activeInn.legalBalls);
  const reqRate =
    runsNeeded !== null && runsNeeded > 0 && ballsLeft > 0
      ? ((runsNeeded * 6) / ballsLeft).toFixed(2)
      : null;

  return (
    <section aria-label="Live score summary">
      <article className="card-elevated bg-surface-container text-on-surface-container border border-outline rounded-md p-gutter-md flex flex-col gap-gutter-xs transition-colors duration-200">
        <div className="flex items-center justify-between gap-gutter-sm">
          <div className="flex flex-col gap-gutter-xs min-w-0">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <h2 className="font-headline text-title-md text-on-surface">
                {match.teamAShort} vs {match.teamBShort}
              </h2>
              <span className="font-body text-label-sm bg-pitch-emerald-container text-on-pitch-emerald-container px-gutter-sm py-gutter-xs rounded-full">
                {match.currentInnings === 1 ? '1st Innings' : '2nd Innings'}
              </span>
              {targetRuns !== null && (
                <span className="font-mono text-mono-sm text-boundary-amber tabular-nums">
                  Target {targetRuns}
                </span>
              )}
            </div>
            <p className="font-body text-body-sm text-on-surface-variant truncate">
              {strikerLine}
              {nonStrikerLine ? (
                <span className="hidden sm:inline"> • {nonStrikerLine}</span>
              ) : null}
              {bowlerLine ? ` • ${bowlerLine}` : ''}
            </p>
          </div>
          <div className="flex flex-col items-end shrink-0">
            <span className="font-mono text-headline-lg text-on-surface tabular-nums">
              {activeInn.runs}/{activeInn.wickets}
            </span>
            <span className="font-mono text-mono-sm text-pitch-emerald tabular-nums">
              ({activeInn.overs} ov) CRR {activeInn.runRate}
            </span>
          </div>
        </div>

        {runsNeeded !== null && (
          <div className="pt-gutter-xs border-t border-outline/60 font-mono text-mono-sm text-on-surface-variant tabular-nums flex flex-wrap items-center justify-between gap-2">
            <span>
              {runsNeeded === 0
                ? `${activeInn.battingTeam} reached the target!`
                : match.status === 'completed'
                  ? `Match complete — ${match.teamA} won by ${runsNeeded - 1} run${runsNeeded - 1 === 1 ? '' : 's'}`
                  : `${activeInn.battingTeam} need ${runsNeeded} off ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}`}
            </span>
            {reqRate && match.status !== 'completed' && (
              <span className="text-boundary-amber">RRR {reqRate}</span>
            )}
          </div>
        )}
      </article>

      {isOffline && (
        <div
          role="status"
          className="mt-gutter-xs px-gutter-md py-gutter-xs rounded bg-boundary-amber-container text-on-boundary-amber-container border border-outline font-body text-body-sm flex items-center justify-between gap-2"
        >
          <span>Offline mode — showing cached PWA scorecard</span>
          {cachedAt && (
            <span className="font-mono text-mono-sm">
              Saved {new Date(cachedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
