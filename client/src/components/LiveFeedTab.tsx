import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import type { AuthUser, BallRecord, InningsSummaryData, MatchSummary } from '../types';

interface LiveFeedTabProps {
  match: MatchSummary | null;
  balls: BallRecord[];
  inningsSummaries: InningsSummaryData[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  user: AuthUser | null;
  onSummaryLoaded: (summary: InningsSummaryData) => void;
  onMatchRefresh: () => void;
}

function ballOverLabel(ball: BallRecord): string {
  if (ball.isLegal && ball.legalBallsInInnings > 0) {
    const overIdx = Math.floor((ball.legalBallsInInnings - 1) / 6);
    const ballIdx = ((ball.legalBallsInInnings - 1) % 6) + 1;
    return `${overIdx}.${ballIdx}`;
  }
  return ball.displayOver;
}

function ballBadge(ball: BallRecord): { text: string; cls: string } {
  if (ball.isWicket) {
    return {
      text: 'W',
      cls: 'bg-wicket-crimson-container text-on-wicket-crimson-container border-wicket-crimson'
    };
  }
  if (ball.extraType === 'wide') {
    return {
      text: `${ball.totalRuns}wd`,
      cls: 'bg-boundary-amber-container text-on-boundary-amber-container border-boundary-amber'
    };
  }
  if (ball.extraType === 'noball') {
    return {
      text: `${ball.totalRuns}nb`,
      cls: 'bg-boundary-amber-container text-on-boundary-amber-container border-boundary-amber'
    };
  }
  if (ball.runs === 6) {
    return {
      text: '6',
      cls: 'bg-pitch-emerald text-on-pitch-emerald border-pitch-emerald'
    };
  }
  if (ball.runs === 4) {
    return {
      text: '4',
      cls: 'bg-boundary-amber text-on-boundary-amber border-boundary-amber'
    };
  }
  return {
    text: String(ball.totalRuns),
    cls: 'bg-surface-container-high text-on-surface border-outline'
  };
}

function ballTag(ball: BallRecord): string | null {
  if (ball.isWicket) return 'WICKET';
  if (ball.extraType === 'wide') return 'WIDE';
  if (ball.extraType === 'noball') return 'NO BALL';
  if (ball.extraType === 'legbye') return 'LEG BYE';
  if (ball.extraType === 'bye') return 'BYE';
  if (ball.runs === 6) return 'SIX';
  if (ball.runs === 4) return 'FOUR';
  if (ball.totalRuns === 0) return 'DOT';
  return null;
}

export function LiveFeedTab({
  match,
  balls,
  inningsSummaries,
  loading,
  error,
  onRetry,
  user,
  onSummaryLoaded,
  onMatchRefresh
}: LiveFeedTabProps) {
  const [showScorecard, setShowScorecard] = useState(false);
  const [showAllBalls, setShowAllBalls] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [simMsg, setSimMsg] = useState<string | null>(null);
  const [simIsError, setSimIsError] = useState(false);

  if (loading) {
    return (
      <div className="flex flex-col gap-gutter-md" aria-busy="true">
        <div className="h-24 rounded-md bg-surface-container border border-outline animate-pulse" />
        <div className="h-28 rounded-md bg-surface-container border border-outline animate-pulse" />
        <div className="h-28 rounded-md bg-surface-container border border-outline animate-pulse" />
      </div>
    );
  }

  if (error && balls.length === 0) {
    return (
      <div
        role="alert"
        className="bg-surface-container border border-wicket-crimson rounded-md p-gutter-lg flex flex-col gap-gutter-sm"
      >
        <h2 className="font-headline text-title-md text-on-surface">Unable to load live feed</h2>
        <p className="font-body text-body-sm text-on-surface-variant">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="btn-primary self-start min-h-[44px] px-gutter-md rounded bg-pitch-emerald text-on-pitch-emerald font-body text-label-lg"
        >
          Retry
        </button>
      </div>
    );
  }

  const activeInn =
    match && match.currentInnings === 2 && match.innings2 ? match.innings2 : match?.innings1;
  const currentInnBalls = balls.filter((b) => !match || b.innings === match.currentInnings);
  const lastOverNum =
    currentInnBalls.length > 0 ? currentInnBalls[currentInnBalls.length - 1].overNumber : 1;
  const currentOverBalls = currentInnBalls.filter((b) => b.overNumber === lastOverNum);
  const currentOverRuns = currentOverBalls.reduce((sum, b) => sum + b.totalRuns, 0);
  const currentOverWkts = currentOverBalls.filter((b) => b.isWicket).length;

  const handleLoadSummary = async (inningsNum: number) => {
    if (!match) return;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const summary = await api.getInningsSummary(match.id, inningsNum);
      onSummaryLoaded(summary);
    } catch (err) {
      setSummaryError(
        err instanceof ApiError ? err.message : 'Unable to refresh innings highlights right now.'
      );
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleSimulate = async (action: 'ball' | 'over' | 'reset' | 'pause' | 'resume') => {
    if (!match) return;
    setSimBusy(true);
    setSimMsg(null);
    setSimIsError(false);
    try {
      await api.simulate(match.id, action);
      setSimMsg(`Admin action "${action}" executed.`);
      onMatchRefresh();
    } catch (err) {
      setSimIsError(true);
      setSimMsg(err instanceof ApiError ? err.message : 'Simulate failed');
    } finally {
      setSimBusy(false);
    }
  };

  const reversedBalls = [...balls].reverse();
  const visibleBalls = showAllBalls ? reversedBalls : reversedBalls.slice(0, 30);

  return (
    <div className="flex flex-col gap-gutter-md">
      {user?.role === 'admin' && match && (
        <section
          aria-label="Admin match simulator controls"
          className="bg-surface-container border border-boundary-amber rounded-md p-gutter-md flex flex-col gap-gutter-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-body text-label-lg text-boundary-amber flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                admin_panel_settings
              </span>
              <span>Admin Simulator Controls</span>
            </h2>
            {simMsg && (
              <span
                role={simIsError ? 'alert' : 'status'}
                className={`font-mono text-mono-sm ${simIsError ? 'text-wicket-crimson' : 'text-on-surface-variant'}`}
              >
                {simMsg}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-gutter-sm">
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimulate('ball')}
              className="btn-primary min-h-[44px] px-gutter-md rounded bg-pitch-emerald text-on-pitch-emerald font-body text-label-sm font-semibold disabled:opacity-50"
            >
              +1 Ball
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimulate('over')}
              className="btn-surface min-h-[44px] px-gutter-md rounded bg-surface-container-high border border-outline text-on-surface font-body text-label-sm disabled:opacity-50"
            >
              +1 Over (6 balls)
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimulate(match.simulatorPaused ? 'resume' : 'pause')}
              className="btn-surface min-h-[44px] px-gutter-md rounded bg-surface-container-high border border-outline text-boundary-amber font-body text-label-sm disabled:opacity-50"
            >
              {match.simulatorPaused ? 'Resume Auto-Sim' : 'Pause Auto-Sim'}
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => handleSimulate('reset')}
              className="btn-danger min-h-[44px] px-gutter-md rounded bg-wicket-crimson-container text-on-wicket-crimson-container border border-wicket-crimson font-body text-label-sm disabled:opacity-50"
            >
              Reset Match
            </button>
          </div>
        </section>
      )}

      {/* Current Over Strip + Scorecard Toggle */}
      <section className="card-elevated bg-surface-container border border-outline rounded-md p-gutter-md flex flex-col gap-gutter-sm transition-colors duration-200">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <h2 className="font-body text-label-lg text-on-surface">
              Over {lastOverNum} Tracker
            </h2>
            <span className="font-mono text-mono-sm text-pitch-emerald tabular-nums">
              {currentOverRuns} run{currentOverRuns === 1 ? '' : 's'}
              {currentOverWkts > 0 ? ` • ${currentOverWkts} wkt${currentOverWkts === 1 ? '' : 's'}` : ''}
            </span>
          </div>
          <button
            type="button"
            aria-expanded={showScorecard}
            aria-controls="full-scorecard-panel"
            onClick={() => setShowScorecard((v) => !v)}
            className="btn-surface min-h-[44px] px-gutter-md rounded bg-surface-container-high border border-outline text-pitch-emerald font-body text-label-sm inline-flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {showScorecard ? 'expand_less' : 'scoreboard'}
            </span>
            <span>{showScorecard ? 'Hide Scorecard' : 'Full Scorecard & AI Highlights'}</span>
          </button>
        </div>

        <ul className="flex flex-wrap gap-gutter-xs" aria-label={`Balls in over ${lastOverNum}`}>
          {currentOverBalls.length === 0 ? (
            <li className="font-body text-body-sm text-on-surface-variant">
              Waiting for first ball...
            </li>
          ) : (
            currentOverBalls.map((b) => {
              const badge = ballBadge(b);
              return (
                <li
                  key={b.seq}
                  aria-label={`Over ${b.overNumber} ball ${b.ballInOver}: ${badge.text}`}
                  className={`min-w-[36px] h-[36px] px-2 rounded border font-mono text-mono-sm flex items-center justify-center tabular-nums ${badge.cls}`}
                >
                  {badge.text}
                </li>
              );
            })
          )}
        </ul>
      </section>

      {/* Expandable Full Scorecard + AI Innings Summary (G2) */}
      {showScorecard && match && activeInn && (
        <section
          id="full-scorecard-panel"
          aria-label="Full scorecard and AI innings highlights"
          className="bg-surface-container border border-outline rounded-md p-gutter-md flex flex-col gap-gutter-lg"
        >
          {/* AI Innings Highlights */}
          <div className="bg-surface-container-high border border-outline rounded-md p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-body text-label-lg text-on-surface flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-pitch-emerald" aria-hidden="true">
                  auto_awesome
                </span>
                <span>AI Innings Summary (3 Highlights)</span>
              </h3>
              <button
                type="button"
                disabled={summaryLoading}
                onClick={() => handleLoadSummary(activeInn.innings)}
                className="btn-surface min-h-[44px] px-gutter-md rounded bg-pitch-emerald-container text-on-pitch-emerald-container border border-outline font-body text-label-sm inline-flex items-center gap-1.5"
              >
                <span className={`material-symbols-outlined text-[16px] ${summaryLoading ? 'animate-spin' : ''}`} aria-hidden="true">
                  refresh
                </span>
                <span>{summaryLoading ? 'Generating...' : 'Refresh Highlights'}</span>
              </button>
            </div>
            {summaryError && (
              <p role="alert" className="font-body text-body-sm text-wicket-crimson">
                {summaryError}
              </p>
            )}
            {(() => {
              const summary =
                inningsSummaries.find((s) => s.innings === activeInn.innings) ||
                inningsSummaries[0];
              if (!summary) {
                return (
                  <p className="font-body text-body-sm text-on-surface-variant">
                    Highlights auto-generate at innings break, or click Refresh Highlights for a live snapshot.
                  </p>
                );
              }
              return (
                <ul className="list-disc pl-5 flex flex-col gap-1 font-body text-body-sm text-on-surface-variant">
                  {summary.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              );
            })()}
          </div>

          {/* Batting Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-body text-body-sm">
              <caption className="text-left font-headline text-title-md text-on-surface mb-2">
                {activeInn.battingTeam} Batting — {activeInn.runs}/{activeInn.wickets} ({activeInn.overs} ov)
              </caption>
              <thead>
                <tr className="border-b border-outline text-on-surface-variant text-label-sm">
                  <th scope="col" className="py-2 pr-3">Batter</th>
                  <th scope="col" className="py-2 px-2 text-right">R</th>
                  <th scope="col" className="py-2 px-2 text-right">B</th>
                  <th scope="col" className="py-2 px-2 text-right">4s</th>
                  <th scope="col" className="py-2 px-2 text-right">6s</th>
                  <th scope="col" className="py-2 pl-2 text-right">SR</th>
                </tr>
              </thead>
              <tbody>
                {activeInn.batters.map((bat) => (
                  <tr key={bat.name} className="border-b border-outline/60">
                    <th scope="row" className="py-2 pr-3 font-normal">
                      <span className="font-semibold text-on-surface">
                        {bat.name}
                        {bat.onCrease ? '*' : ''}
                      </span>
                      <span className="block text-[12px] text-on-surface-variant">
                        {bat.isOut ? bat.dismissal : bat.onCrease ? 'batting' : 'not out'}
                      </span>
                    </th>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-on-surface font-semibold">
                      {bat.runs}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-on-surface-variant">
                      {bat.balls}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-on-surface-variant">
                      {bat.fours}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-on-surface-variant">
                      {bat.sixes}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-pitch-emerald">
                      {bat.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Bowling Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-body text-body-sm">
              <caption className="text-left font-headline text-title-md text-on-surface mb-2">
                {activeInn.bowlingTeam} Bowling (Extras: {activeInn.extras.total})
              </caption>
              <thead>
                <tr className="border-b border-outline text-on-surface-variant text-label-sm">
                  <th scope="col" className="py-2 pr-3">Bowler</th>
                  <th scope="col" className="py-2 px-2 text-right">O</th>
                  <th scope="col" className="py-2 px-2 text-right">M</th>
                  <th scope="col" className="py-2 px-2 text-right">R</th>
                  <th scope="col" className="py-2 px-2 text-right">W</th>
                  <th scope="col" className="py-2 pl-2 text-right">Econ</th>
                </tr>
              </thead>
              <tbody>
                {activeInn.bowlers.map((bw) => (
                  <tr key={bw.name} className="border-b border-outline/60">
                    <th scope="row" className="py-2 pr-3 font-semibold text-on-surface">
                      {bw.name}
                    </th>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">{bw.overs}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-on-surface-variant">
                      {bw.maidens}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">{bw.runsConceded}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-pitch-emerald font-semibold">
                      {bw.wickets}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-on-surface-variant">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Ball-by-ball Commentary Stream */}
      <section aria-label="Ball by ball commentary" className="flex flex-col gap-gutter-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-headline text-title-md text-on-surface">Ball-by-Ball Commentary</h2>
          {reversedBalls.length > 0 && (
            <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
              {visibleBalls.length} of {reversedBalls.length} balls
            </span>
          )}
        </div>
        {visibleBalls.length === 0 ? (
          <div className="card-elevated bg-surface-container border border-outline rounded-md p-gutter-lg text-center">
            <p className="font-body text-body-md text-on-surface-variant">
              No balls bowled yet. Live commentary will stream automatically as the match begins.
            </p>
          </div>
        ) : (
          <>
            <ul className="flex flex-col gap-gutter-sm">
              {visibleBalls.map((ball, idx) => {
                const badge = ballBadge(ball);
                const tag = ballTag(ball);
                const isLatest = idx === 0;
                return (
                  <li
                    key={ball.seq}
                    className={`content-auto card-elevated bg-surface-container border rounded-md p-gutter-md flex items-start gap-gutter-md transition-colors duration-200 ${
                      isLatest ? 'border-pitch-emerald/60 ball-arrive' : 'border-outline'
                    }`}
                  >
                    <div className="flex flex-col items-center gap-1 shrink-0 w-12">
                      <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                        {ballOverLabel(ball)}
                      </span>
                      <span
                        className={`min-w-[34px] h-[28px] px-1.5 rounded border font-mono text-mono-sm flex items-center justify-center tabular-nums ${badge.cls}`}
                      >
                        {badge.text}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-body text-label-sm text-on-surface inline-flex flex-wrap items-center gap-1.5">
                          <span>{ball.bowler} to {ball.striker}</span>
                          {tag && (
                            <span className="px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant font-mono text-[10px] tracking-wide">
                              {tag}
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                          {ball.scoreRuns}/{ball.scoreWickets} • #{ball.seq}
                        </span>
                      </div>
                      <p className="font-body text-body-md text-on-surface-variant text-pretty">
                        {ball.commentary}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
            {reversedBalls.length > 30 && (
              <button
                type="button"
                onClick={() => setShowAllBalls((v) => !v)}
                className="btn-chip self-center min-h-[44px] px-gutter-lg rounded-full bg-surface-container border border-outline text-on-surface font-body text-label-sm"
              >
                {showAllBalls ? 'Show fewer balls' : `Show all ${reversedBalls.length} balls`}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
