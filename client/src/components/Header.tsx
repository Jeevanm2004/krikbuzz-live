import type { ResolvedTheme } from '../lib/theme';
import type { AuthUser, ConnectionState, MatchSummary } from '../types';

interface HeaderProps {
  matches: MatchSummary[];
  selectedMatchId: string;
  onSelectMatch: (id: string) => void;
  connectionState: ConnectionState;
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
  theme: ResolvedTheme;
  onToggleTheme: () => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export function Header({
  matches,
  selectedMatchId,
  onSelectMatch,
  connectionState,
  notificationsEnabled,
  onToggleNotifications,
  theme,
  onToggleTheme,
  user,
  onOpenAuth,
  onLogout
}: HeaderProps) {
  const statusConfig =
    connectionState === 'live'
      ? {
          label: 'LIVE',
          pillClass: 'bg-pitch-emerald-container text-on-pitch-emerald-container',
          dotClass: 'bg-pitch-emerald live-dot-pulse'
        }
      : connectionState === 'reconnecting'
        ? {
            label: 'SYNCING',
            pillClass: 'bg-boundary-amber-container text-on-boundary-amber-container',
            dotClass: 'bg-boundary-amber live-dot-pulse'
          }
        : {
            label: 'OFFLINE',
            pillClass: 'bg-wicket-crimson-container text-on-wicket-crimson-container',
            dotClass: 'bg-wicket-crimson'
          };

  return (
    <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-outline transition-colors duration-200">
      <div className="max-w-7xl mx-auto px-page-margin py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm">
          <div className="w-8 h-8 rounded bg-pitch-emerald text-on-pitch-emerald flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              sports_cricket
            </span>
          </div>
          <h1 className="font-headline text-headline-md text-on-surface tracking-tight">
            Krikbuzz Live
          </h1>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-gutter-xs min-h-[44px] px-gutter-md rounded-full border border-outline font-body text-label-sm ${statusConfig.pillClass}`}
          >
            <span className={`w-2 h-2 rounded-full ${statusConfig.dotClass}`} aria-hidden="true" />
            <span>{statusConfig.label}</span>
          </span>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="btn-icon inline-flex items-center justify-center w-[44px] h-[44px] rounded border border-outline bg-surface-container text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined btn-icon-glyph text-[20px]" aria-hidden="true">
              {theme === 'dark' ? 'light_mode' : 'dark_mode'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleNotifications}
            aria-label="Toggle wicket notifications"
            aria-pressed={notificationsEnabled}
            className={`btn-icon inline-flex items-center justify-center w-[44px] h-[44px] rounded border border-outline ${
              notificationsEnabled
                ? 'bg-surface-container-high text-pitch-emerald'
                : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span
              className="material-symbols-outlined btn-icon-glyph text-[20px]"
              aria-hidden="true"
              style={{ fontVariationSettings: notificationsEnabled ? "'FILL' 1" : "'FILL' 0" }}
            >
              {notificationsEnabled ? 'notifications_active' : 'notifications'}
            </span>
          </button>

          {user ? (
            <div className="flex items-center gap-gutter-xs">
              <button
                type="button"
                onClick={onOpenAuth}
                aria-label={`Account: ${user.name} (${user.role})`}
                className="btn-surface inline-flex items-center justify-center gap-gutter-xs min-h-[44px] px-gutter-md rounded bg-surface-container-high text-on-surface-container-high border border-outline font-body text-label-lg"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  person
                </span>
                <span className="max-w-[110px] truncate">{user.name}</span>
                {user.role === 'admin' && (
                  <span className="px-1.5 py-0.5 rounded bg-boundary-amber-container text-on-boundary-amber-container text-[11px] font-mono">
                    ADMIN
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Sign out"
                className="btn-icon inline-flex items-center justify-center w-[44px] h-[44px] rounded bg-surface-container text-on-surface-variant border border-outline hover:text-wicket-crimson"
              >
                <span className="material-symbols-outlined btn-icon-glyph text-[18px]" aria-hidden="true">
                  logout
                </span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="btn-surface inline-flex items-center justify-center gap-gutter-xs min-h-[44px] px-gutter-md rounded bg-surface-container-high text-on-surface-container-high border border-outline font-body text-label-lg"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                person
              </span>
              <span>Sign in</span>
            </button>
          )}
        </div>

        <div className="relative w-full">
          <label htmlFor="match-selector" className="visually-hidden">
            Select live match
          </label>
          <select
            id="match-selector"
            value={selectedMatchId}
            onChange={(e) => onSelectMatch(e.target.value)}
            className="control-border min-h-[44px] w-full appearance-none pl-gutter-md pr-10 py-gutter-xs rounded bg-surface-container text-on-surface border font-body text-base cursor-pointer"
          >
            {matches.length === 0 ? (
              <option value="demo">Live: IND vs AUS — Demo Match</option>
            ) : (
              matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))
            )}
          </select>
          <span
            className="material-symbols-outlined pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant"
            aria-hidden="true"
          >
            expand_more
          </span>
        </div>
      </div>
    </header>
  );
}
