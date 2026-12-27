import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type {
  AuthUser,
  BallRecord,
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionRecord
} from '../types';

interface PredictTabProps {
  match: MatchSummary | null;
  balls: BallRecord[];
  user: AuthUser | null;
  onOpenAuth: () => void;
  refreshSignal: number;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over / wicket' },
  { value: '6-10', label: '6–10 runs', hint: 'Balanced scoring' },
  { value: '11+', label: '11+ runs', hint: 'Big hitting over' }
];

export function PredictTab({
  match,
  balls,
  user,
  onOpenAuth,
  refreshSignal
}: PredictTabProps) {
  const [selectedOver, setSelectedOver] = useState<number>(1);
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!match) return;
    setError(null);
    try {
      const [lbRes, predRes] = await Promise.all([
        api.getLeaderboard(match.id),
        user ? api.getPredictions(match.id) : Promise.resolve({ predictions: [] })
      ]);
      setLeaderboard(lbRes.leaderboard);
      setPredictions(predRes.predictions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load predictions');
    } finally {
      setLoading(false);
    }
  }, [match, user]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  const currentInnings = match?.currentInnings ?? 1;
  const innBalls = balls.filter((b) => b.innings === currentInnings);
  const startedOvers = new Set(innBalls.map((b) => b.overNumber));
  const highestStarted = innBalls.reduce((m, b) => Math.max(m, b.overNumber), 0);
  const nextOpenOver = Math.min(highestStarted + 1, match?.oversLimit ?? 20);

  useEffect(() => {
    if (startedOvers.has(selectedOver) || selectedOver < nextOpenOver) {
      setSelectedOver(nextOpenOver);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextOpenOver, currentInnings]);

  const candidateOvers = match
    ? [
        highestStarted > 0 ? highestStarted : 1,
        nextOpenOver,
        Math.min(nextOpenOver + 1, match.oversLimit)
      ].filter((v, idx, arr) => v >= 1 && v <= match.oversLimit && arr.indexOf(v) === idx)
    : [1];

  const isOverLocked = startedOvers.has(selectedOver) || match?.status === 'completed';
  const existingForOver = predictions.find(
    (p) => p.innings === currentInnings && p.over === selectedOver
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!match) return;
    if (!user) {
      onOpenAuth();
      return;
    }
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitting(true);
    try {
      await api.submitPrediction(match.id, {
        innings: currentInnings,
        over: selectedOver,
        bucket: selectedBucket
      });
      setSubmitSuccess(`Prediction locked in for Innings ${currentInnings}, Over ${selectedOver} (${selectedBucket} runs).`);
      await loadData();
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Prediction failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-md">
      <section className="bg-surface-container border border-outline rounded-md p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-title-md text-on-surface">Over Runs Predictor</h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              10 pts exact bucket • 3 pts adjacent • Locks when first ball of over is bowled
            </p>
          </div>
          <span
            className={`px-gutter-sm py-1 rounded-full font-body text-label-sm ${
              isOverLocked
                ? 'bg-wicket-crimson-container text-on-wicket-crimson-container'
                : 'bg-pitch-emerald-container text-on-pitch-emerald-container'
            }`}
          >
            {isOverLocked ? `Over ${selectedOver} Locked` : `Over ${selectedOver} Open`}
          </span>
        </div>

        {/* Over selector */}
        <div className="flex flex-wrap gap-gutter-sm" role="group" aria-label="Select over to predict">
          {candidateOvers.map((ov) => {
            const locked = startedOvers.has(ov);
            const active = selectedOver === ov;
            return (
              <button
                key={ov}
                type="button"
                onClick={() => {
                  setSelectedOver(ov);
                  setSubmitError(null);
                  setSubmitSuccess(null);
                }}
                className={`min-h-[44px] px-gutter-md rounded border font-mono text-mono-sm flex items-center gap-1.5 ${
                  active
                    ? 'btn-primary bg-pitch-emerald text-on-pitch-emerald border-pitch-emerald font-semibold'
                    : 'btn-surface bg-surface-container-high text-on-surface border-outline'
                }`}
              >
                <span>Over {ov}</span>
                <span className="text-[11px] opacity-80">{locked ? 'Locked' : 'Open'}</span>
              </button>
            );
          })}
        </div>

        {!user && (
          <div className="p-gutter-md rounded bg-surface-container-high border border-outline flex flex-wrap items-center justify-between gap-gutter-sm">
            <p className="font-body text-body-sm text-on-surface-variant">
              Sign in as a fan to submit predictions and climb the leaderboard.
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="btn-primary min-h-[44px] px-gutter-md rounded bg-pitch-emerald text-on-pitch-emerald font-body text-label-sm font-semibold"
            >
              Sign in to Predict
            </button>
          </div>
        )}

        {existingForOver && (
          <div
            role="status"
            className="p-gutter-md rounded bg-pitch-emerald-container text-on-pitch-emerald-container border border-outline font-body text-body-sm"
          >
            Your pick for Innings {currentInnings}, Over {selectedOver}:{' '}
            <strong className="font-mono">{existingForOver.bucket}</strong>
            {existingForOver.points !== null
              ? ` — Scored ${existingForOver.points} pts (Actual: ${existingForOver.actualRuns} runs, ${existingForOver.actualBucket})`
              : ' — Waiting for over to finish'}
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="p-gutter-sm rounded bg-wicket-crimson-container text-on-wicket-crimson-container border border-wicket-crimson font-body text-body-sm"
          >
            {submitError}
          </div>
        )}
        {submitSuccess && (
          <div
            role="status"
            className="p-gutter-sm rounded bg-pitch-emerald-container text-on-pitch-emerald-container border border-outline font-body text-body-sm"
          >
            {submitSuccess}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
          <fieldset className="grid grid-cols-3 gap-gutter-sm">
            <legend className="visually-hidden">Choose runs bucket for Over {selectedOver}</legend>
            {BUCKETS.map((b) => {
              const checked = selectedBucket === b.value;
              const disabled = isOverLocked || Boolean(existingForOver);
              return (
                <label
                  key={b.value}
                  className={`min-h-[56px] p-gutter-sm rounded-md border flex flex-col items-center justify-center text-center transition-all duration-150 focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-pitch-emerald ${
                    checked
                      ? 'bg-pitch-emerald-container border-pitch-emerald text-on-pitch-emerald-container shadow-sm scale-[1.01]'
                      : 'control-border bg-surface-container-high text-on-surface'
                  } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:border-pitch-emerald hover:-translate-y-0.5 active:scale-[0.97]'}`}
                >
                  <input
                    type="radio"
                    name="prediction-bucket"
                    value={b.value}
                    checked={checked}
                    disabled={disabled}
                    onChange={() => setSelectedBucket(b.value)}
                    className="visually-hidden"
                  />
                  <span className="font-mono text-mono-md">{b.label}</span>
                  <span className="font-body text-[11px] text-on-surface-variant">{b.hint}</span>
                </label>
              );
            })}
          </fieldset>

          <button
            type="submit"
            disabled={submitting || isOverLocked || Boolean(existingForOver)}
            className="btn-primary min-h-[44px] rounded bg-pitch-emerald text-on-pitch-emerald font-body text-label-lg font-semibold disabled:opacity-50"
          >
            {submitting
              ? 'Submitting...'
              : existingForOver
                ? 'Prediction Submitted (1 per over)'
                : isOverLocked
                  ? `Over ${selectedOver} Locked`
                  : `Lock In Prediction for Over ${selectedOver}`}
          </button>
        </form>
      </section>

      {/* Your Predictions History */}
      {user && predictions.length > 0 && (
        <section className="card-elevated bg-surface-container border border-outline rounded-md p-gutter-lg flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-on-surface">Your Predictions</h2>
          <ul className="flex flex-wrap gap-gutter-sm" aria-label="Submitted predictions history">
            {[...predictions].reverse().slice(0, 8).map((p) => (
              <li
                key={p.id}
                className={`px-gutter-md py-gutter-xs rounded border font-mono text-mono-sm tabular-nums ${
                  p.points === 10
                    ? 'bg-pitch-emerald-container text-on-pitch-emerald-container border-pitch-emerald'
                    : p.points === 3
                      ? 'bg-boundary-amber-container text-on-boundary-amber-container border-boundary-amber'
                      : p.points === 0
                        ? 'bg-wicket-crimson-container text-on-wicket-crimson-container border-wicket-crimson'
                        : 'bg-surface-container-high text-on-surface-variant border-outline'
                }`}
              >
                I{p.innings}·Ov {p.over}: {p.bucket} →{' '}
                {p.points !== null ? `+${p.points} pts` : 'Pending'}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Fan Leaderboard */}
      <section className="card-elevated bg-surface-container border border-outline rounded-md p-gutter-lg flex flex-col gap-gutter-sm">
        <h2 className="font-headline text-title-md text-on-surface">Match Leaderboard</h2>

        {loading ? (
          <div className="h-24 bg-surface-container-high rounded animate-pulse" aria-busy="true" />
        ) : error ? (
          <div role="alert" className="text-body-sm text-wicket-crimson flex items-center gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={loadData}
              className="underline text-pitch-emerald min-h-[44px] px-2"
            >
              Retry
            </button>
          </div>
        ) : leaderboard.length === 0 ? (
          <p className="font-body text-body-sm text-on-surface-variant">
            No predictions scored yet. Predict the next over to top the board!
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-body text-body-sm">
              <caption className="visually-hidden">Fan prediction leaderboard</caption>
              <thead>
                <tr className="border-b border-outline text-on-surface-variant text-label-sm">
                  <th scope="col" className="py-2 pr-2">#</th>
                  <th scope="col" className="py-2 px-2">Fan</th>
                  <th scope="col" className="py-2 px-2 text-right">Exact</th>
                  <th scope="col" className="py-2 pl-2 text-right">Points</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row) => {
                  const isMe = user && row.userId === user.id;
                  return (
                    <tr
                      key={row.userId}
                      className={`border-b border-outline/60 ${
                        isMe ? 'bg-pitch-emerald-container/40' : ''
                      }`}
                    >
                      <td className="py-2 pr-2 font-mono tabular-nums text-on-surface-variant">
                        {row.rank}
                      </td>
                      <th scope="row" className="py-2 px-2 font-semibold text-on-surface">
                        <span>{row.name}</span>
                        {isMe && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-pitch-emerald text-on-pitch-emerald font-mono text-[10px]">
                            YOU
                          </span>
                        )}
                      </th>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-on-surface-variant">
                        {row.exactHits}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-pitch-emerald font-semibold">
                        {row.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
