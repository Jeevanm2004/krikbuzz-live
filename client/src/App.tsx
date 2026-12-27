import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './lib/api';
import { loadAllOfflineMatches, loadOfflineSnapshot, saveOfflineSnapshot } from './lib/offlineCache';
import { createMatchWsClient, type WsIncomingEvent } from './lib/wsClient';
import {
  getActivePushSubscription,
  subscribeWicketPush,
  unsubscribeWicketPush
} from './lib/push';
import { getResolvedTheme, subscribeThemeChanges, toggleTheme, type ResolvedTheme } from './lib/theme';
import type {
  ActiveTab,
  AuthUser,
  BallRecord,
  ChatMessage,
  ConnectionState,
  InningsSummaryData,
  MatchSummary
} from './types';
import { Header } from './components/Header';
import { ScoreStrip } from './components/ScoreStrip';
import { TabNav } from './components/TabNav';
import { LiveFeedTab } from './components/LiveFeedTab';
import { PredictTab } from './components/PredictTab';
import { ChatTab } from './components/ChatTab';
import { AskAiTab } from './components/AskAiTab';
import { AuthDialog } from './components/AuthDialog';

export function App() {
  const initialTab = (() => {
    const param = new URLSearchParams(window.location.search).get('tab');
    if (param === 'predict' || param === 'chat' || param === 'ask' || param === 'live') {
      return param;
    }
    return 'live';
  })();

  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTab);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [inningsSummaries, setInningsSummaries] = useState<InningsSummaryData[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('reconnecting');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [predictRefreshSignal, setPredictRefreshSignal] = useState(0);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);

  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [pushModeActive, setPushModeActive] = useState(false);
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const [wicketToast, setWicketToast] = useState<string | null>(null);
  const [theme, setTheme] = useState<ResolvedTheme>(() => getResolvedTheme());

  useEffect(() => subscribeThemeChanges(setTheme), []);

  const [wsReadyMatchId, setWsReadyMatchId] = useState<string | null>(null);
  const lastSeqRef = useRef<number>(0);
  const loadRequestIdRef = useRef<number>(0);
  const prevPushMatchRef = useRef<string | null>(null);
  const notificationsRef = useRef(false);
  const pushModeRef = useRef(false);
  notificationsRef.current = notificationsEnabled;
  pushModeRef.current = pushModeActive;

  // Keep page title descriptive for accessibility & tabs
  useEffect(() => {
    const tabLabels: Record<ActiveTab, string> = {
      live: 'Live Feed',
      predict: 'Predict',
      chat: 'Fan Chat',
      ask: 'Ask AI'
    };
    const matchLabel = match ? `${match.teamAShort} vs ${match.teamBShort}` : 'Krikbuzz Live';
    document.title = `${matchLabel} — ${tabLabels[activeTab]} | Krikbuzz Live`;
  }, [match, activeTab]);

  // Restore active Web Push subscription state on mount
  useEffect(() => {
    void getActivePushSubscription().then((sub) => {
      if (sub) {
        setNotificationsEnabled(true);
        setPushModeActive(true);
      }
    });
  }, []);

  // Keep push subscription aligned when switching matches (unsubscribe old match first)
  useEffect(() => {
    if (!notificationsEnabled || !pushModeActive) {
      prevPushMatchRef.current = null;
      return;
    }
    const prevMatch = prevPushMatchRef.current;
    if (prevMatch && prevMatch !== selectedMatchId) {
      void unsubscribeWicketPush(prevMatch);
    }
    prevPushMatchRef.current = selectedMatchId;
    void subscribeWicketPush(selectedMatchId);
  }, [selectedMatchId, notificationsEnabled, pushModeActive]);

  // Restore user session on mount
  useEffect(() => {
    const token = localStorage.getItem('krikbuzz_token');
    if (!token) return;
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        localStorage.removeItem('krikbuzz_token');
      });
  }, []);

  // Online / offline listeners
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => {
      setIsOffline(true);
      setConnectionState('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadMatchData = useCallback(async (matchId: string) => {
    const reqId = ++loadRequestIdRef.current;
    // Reset match-scoped state & seq BEFORE fetching so WS never sends stale since=<seq> from prior match
    lastSeqRef.current = 0;
    setWsReadyMatchId(null);
    setMatch(null);
    setBalls([]);
    setInningsSummaries([]);
    setChatMessages([]);
    setWicketToast(null);
    setLoading(true);
    setError(null);
    setChatLoading(true);
    setChatError(null);

    try {
      const [listRes, detailRes, chatRes] = await Promise.all([
        api.listMatches(),
        api.getMatch(matchId),
        api.getChat(matchId)
      ]);
      if (reqId !== loadRequestIdRef.current) return;
      setMatches(listRes.matches);
      setMatch(detailRes.match);
      setBalls(detailRes.balls);
      setInningsSummaries(detailRes.inningsSummaries);
      setChatMessages(chatRes.messages);
      const maxSeq = detailRes.balls.reduce((m, b) => Math.max(m, b.seq), 0);
      lastSeqRef.current = maxSeq;
      setCachedAt(null);

      saveOfflineSnapshot(matchId, {
        match: detailRes.match,
        balls: detailRes.balls,
        inningsSummaries: detailRes.inningsSummaries
      });
    } catch (err) {
      if (reqId !== loadRequestIdRef.current) return;
      // Fallback to PWA offline cache
      const snap = loadOfflineSnapshot(matchId);
      const offlineMatches = loadAllOfflineMatches();
      if (snap) {
        setMatches(offlineMatches.length > 0 ? offlineMatches : [snap.match]);
        setMatch(snap.match);
        setBalls(snap.balls);
        setInningsSummaries(snap.inningsSummaries);
        const maxSeq = snap.balls.reduce((m, b) => Math.max(m, b.seq), 0);
        lastSeqRef.current = maxSeq;
        setCachedAt(snap.savedAt);
        setIsOffline(true);
        setConnectionState('offline');
      } else {
        setError(err instanceof ApiError ? err.message : 'Unable to reach server');
      }
      setChatError('Chat unavailable offline');
    } finally {
      if (reqId === loadRequestIdRef.current) {
        setLoading(false);
        setChatLoading(false);
        setWsReadyMatchId(matchId);
      }
    }
  }, []);

  const refreshMatchSummaryOnly = useCallback(async (matchId: string) => {
    const reqId = loadRequestIdRef.current;
    try {
      const detailRes = await api.getMatch(matchId);
      if (reqId !== loadRequestIdRef.current) return;
      setMatch(detailRes.match);
      setInningsSummaries(detailRes.inningsSummaries);
      saveOfflineSnapshot(matchId, {
        match: detailRes.match,
        balls: detailRes.balls,
        inningsSummaries: detailRes.inningsSummaries
      });
    } catch {
      // ignore background refresh error
    }
  }, []);

  useEffect(() => {
    void loadMatchData(selectedMatchId);
  }, [selectedMatchId, loadMatchData]);

  // WebSocket live connection with automatic ?since=<lastSeq> replay
  // Waits until initial loadMatchData sets lastSeqRef for this matchId
  useEffect(() => {
    if (wsReadyMatchId !== selectedMatchId) return;
    const cleanup = createMatchWsClient({
      matchId: selectedMatchId,
      getLastSeq: () => lastSeqRef.current,
      onStatusChange: (connected) => {
        if (!navigator.onLine) {
          setConnectionState('offline');
        } else {
          setConnectionState(connected ? 'live' : 'reconnecting');
        }
      },
      onEvent: (event: WsIncomingEvent) => {
        if (event.matchId !== selectedMatchId) return;

        if (event.type === 'match_reset') {
          setBalls([]);
          setInningsSummaries([]);
          void refreshMatchSummaryOnly(selectedMatchId);
          return;
        }

        if (event.type === 'ball') {
          const b = event.ball;
          if (b.seq > lastSeqRef.current) {
            lastSeqRef.current = b.seq;
          }
          setBalls((prev) => {
            if (prev.some((x) => x.seq === b.seq)) return prev;
            const next = [...prev, b];
            return next;
          });
          // Optimistically sync score strip in the same render frame as the wicket alert
          setMatch((prev) => {
            if (!prev || prev.id !== b.matchId) return prev;
            const overs = `${Math.floor(b.legalBallsInInnings / 6)}.${b.legalBallsInInnings % 6}`;
            const runRate =
              b.legalBallsInInnings > 0
                ? ((b.scoreRuns * 6) / b.legalBallsInInnings).toFixed(2)
                : '0.00';
            const innKey = b.innings === 2 ? 'innings2' : 'innings1';
            const existingInn = prev[innKey];
            const updatedInn = existingInn
              ? {
                  ...existingInn,
                  runs: b.scoreRuns,
                  wickets: b.scoreWickets,
                  legalBalls: b.legalBallsInInnings,
                  overs,
                  runRate
                }
              : {
                  innings: b.innings,
                  battingTeam: b.innings === 2 ? prev.teamB : prev.teamA,
                  bowlingTeam: b.innings === 2 ? prev.teamA : prev.teamB,
                  runs: b.scoreRuns,
                  wickets: b.scoreWickets,
                  legalBalls: b.legalBallsInInnings,
                  overs,
                  runRate,
                  extras: { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 },
                  batters: [],
                  bowlers: [],
                  oversList: [],
                  currentStriker: null,
                  currentNonStriker: null,
                  currentBowler: null,
                  completed: false
                };
            return {
              ...prev,
              currentInnings: b.innings,
              [innKey]: updatedInn
            };
          });
          // Only refetch full scorecard on wickets, over completion, or first ball of innings 2
          const shouldRefreshFull =
            b.isWicket ||
            (b.isLegal && b.legalBallsInInnings % 6 === 0) ||
            (b.innings === 2 && b.legalBallsInInnings <= 1);
          if (shouldRefreshFull) {
            void refreshMatchSummaryOnly(selectedMatchId);
          }

          if (b.isWicket) {
            const alertText = `WICKET! ${b.dismissedBatter || b.striker} out (${b.wicketType || 'out'}) at ${b.displayOver} — ${b.scoreRuns}/${b.scoreWickets}`;
            setWicketToast(alertText);
            if (
              notificationsRef.current &&
              !pushModeRef.current &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              try {
                new Notification('Krikbuzz Live — WICKET!', { body: alertText });
              } catch {
                // ignore notification errors on restricted environments
              }
            }
          }
          return;
        }

        if (event.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) => (b.seq === event.seq ? { ...b, commentary: event.commentary } : b))
          );
          return;
        }

        if (event.type === 'chat') {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === event.message.id)) return prev;
            return [...prev, event.message];
          });
          return;
        }

        if (event.type === 'prediction_scored') {
          setPredictRefreshSignal((n) => n + 1);
          return;
        }

        if (event.type === 'innings_summary') {
          setInningsSummaries((prev) => {
            const filtered = prev.filter((s) => s.innings !== event.innings);
            return [
              ...filtered,
              { innings: event.innings, highlights: event.highlights, source: 'gemini' }
            ];
          });
        }
      }
    });

    return cleanup;
  }, [selectedMatchId, wsReadyMatchId, refreshMatchSummaryOnly]);

  const handleToggleNotifications = async () => {
    if (notificationsEnabled) {
      await unsubscribeWicketPush(selectedMatchId);
      setNotificationsEnabled(false);
      setPushModeActive(false);
      prevPushMatchRef.current = null;
      setPushNotice('Wicket push notifications disabled.');
      return;
    }

    const res = await subscribeWicketPush(selectedMatchId);
    const osGranted = 'Notification' in window && Notification.permission === 'granted';
    const enabled = osGranted || res.mode === 'web-push';
    setNotificationsEnabled(enabled);
    setPushModeActive(res.mode === 'web-push');
    if (res.mode === 'web-push') {
      prevPushMatchRef.current = selectedMatchId;
    }
    setPushNotice(res.message);
  };

  const handleAuthenticated = (token: string, authedUser: AuthUser) => {
    localStorage.setItem('krikbuzz_token', token);
    setUser(authedUser);
  };

  const handleLogout = () => {
    localStorage.removeItem('krikbuzz_token');
    setUser(null);
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <a href="#main-content" className="visually-hidden skip-link">
        Skip to main content
      </a>

      <Header
        matches={matches}
        selectedMatchId={selectedMatchId}
        onSelectMatch={setSelectedMatchId}
        connectionState={connectionState}
        notificationsEnabled={notificationsEnabled}
        onToggleNotifications={handleToggleNotifications}
        theme={theme}
        onToggleTheme={() => setTheme(toggleTheme())}
        user={user}
        onOpenAuth={() => setAuthDialogOpen(true)}
        onLogout={handleLogout}
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 w-full max-w-7xl mx-auto px-page-margin py-gutter-md flex flex-col gap-gutter-md"
      >
        {pushNotice && (
          <div
            role="status"
            aria-live="polite"
            className="bg-surface-container border border-outline text-on-surface-variant rounded-md px-gutter-md py-gutter-xs flex items-center justify-between gap-2 font-body text-body-sm"
          >
            <span>{pushNotice}</span>
            <button
              type="button"
              aria-label="Dismiss notification status"
              onClick={() => setPushNotice(null)}
              className="btn-icon min-w-[44px] min-h-[44px] rounded border border-transparent flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        )}

        {wicketToast && (
          <div
            role="status"
            aria-live="polite"
            className="bg-wicket-crimson-container text-on-wicket-crimson-container border border-wicket-crimson rounded-md px-gutter-md py-gutter-sm flex items-center justify-between gap-2"
          >
            <span className="font-body text-label-sm">{wicketToast}</span>
            <button
              type="button"
              aria-label="Dismiss wicket alert"
              onClick={() => setWicketToast(null)}
              className="btn-icon min-w-[44px] min-h-[44px] rounded border border-transparent flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        )}

        <ScoreStrip match={match} isOffline={isOffline} cachedAt={cachedAt} />

        <TabNav activeTab={activeTab} onChangeTab={setActiveTab} />

        <div
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className="flex-1 flex flex-col"
        >
          {activeTab === 'live' && (
            <LiveFeedTab
              match={match}
              balls={balls}
              inningsSummaries={inningsSummaries}
              loading={loading}
              error={error}
              onRetry={() => loadMatchData(selectedMatchId)}
              user={user}
              onSummaryLoaded={(s) =>
                setInningsSummaries((prev) => [...prev.filter((x) => x.innings !== s.innings), s])
              }
              onMatchRefresh={() => refreshMatchSummaryOnly(selectedMatchId)}
            />
          )}

          {activeTab === 'predict' && (
            <PredictTab
              key={selectedMatchId}
              match={match}
              balls={balls}
              user={user}
              onOpenAuth={() => setAuthDialogOpen(true)}
              refreshSignal={predictRefreshSignal}
            />
          )}

          {activeTab === 'chat' && (
            <ChatTab
              key={selectedMatchId}
              matchId={selectedMatchId}
              messages={chatMessages}
              loading={chatLoading}
              error={chatError}
              onRetry={() => loadMatchData(selectedMatchId)}
              user={user}
              onOpenAuth={() => setAuthDialogOpen(true)}
              onMessageSent={(msg) =>
                setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
              }
            />
          )}

          {activeTab === 'ask' && (
            <AskAiTab
              key={selectedMatchId}
              matchId={selectedMatchId}
              matchShortLabel={match ? `${match.teamAShort} vs ${match.teamBShort}` : 'IND vs AUS'}
            />
          )}
        </div>
      </main>

      <AuthDialog
        open={authDialogOpen}
        onClose={() => setAuthDialogOpen(false)}
        onAuthenticated={handleAuthenticated}
        currentUser={user}
      />
    </div>
  );
}
export default App;
