import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type { AuthUser } from '../types';

interface AuthDialogProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: AuthUser) => void;
  currentUser: AuthUser | null;
}

export function AuthDialog({ open, onClose, onAuthenticated, currentUser }: AuthDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setError(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback light dismiss when `closedby="any"` is unsupported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.signup({ email, password, name });
      onAuthenticated(res.token, res.user);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = (kind: 'fan' | 'admin') => {
    setMode('login');
    setError(null);
    if (kind === 'fan') {
      setEmail('fan@krikbuzz.live');
      setPassword('fan12345');
    } else {
      setEmail('admin@krikbuzz.live');
      setPassword('admin12345');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="auth-dialog-title"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      className="w-[min(440px,calc(100vw-32px))] rounded-md bg-surface-container text-on-surface border border-outline p-gutter-lg shadow-2xl"
    >
      <div className="flex items-center justify-between gap-gutter-sm mb-gutter-md">
        <h1 id="auth-dialog-title" className="font-headline text-headline-md text-on-surface">
          {currentUser ? 'Account & Role' : mode === 'login' ? 'Sign in to Krikbuzz' : 'Create Fan Account'}
        </h1>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close dialog"
          className="btn-icon inline-flex items-center justify-center w-[44px] h-[44px] rounded bg-surface-container-high text-on-surface border border-outline"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            close
          </span>
        </button>
      </div>

      {currentUser && (
        <div className="mb-gutter-md p-gutter-md rounded bg-surface-container-high border border-outline text-body-sm">
          <p className="text-on-surface font-semibold">
            Signed in as {currentUser.name} ({currentUser.email})
          </p>
          <p className="text-on-surface-variant mt-1">
            Server-assigned role:{' '}
            <span className="font-mono text-pitch-emerald">{currentUser.role}</span>
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-gutter-xs p-1 bg-surface rounded border border-outline mb-gutter-md">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError(null);
          }}
          className={`min-h-[44px] rounded font-body text-label-sm cursor-pointer transition-all duration-150 active:scale-[0.96] ${
            mode === 'login'
              ? 'bg-pitch-emerald text-on-pitch-emerald font-semibold shadow-sm'
              : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('signup');
            setError(null);
          }}
          className={`min-h-[44px] rounded font-body text-label-sm cursor-pointer transition-all duration-150 active:scale-[0.96] ${
            mode === 'signup'
              ? 'bg-pitch-emerald text-on-pitch-emerald font-semibold shadow-sm'
              : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
          }`}
        >
          Sign up
        </button>
      </div>

      {error && (
        <div
          ref={errorRef}
          id="auth-error"
          role="alert"
          tabIndex={-1}
          className="mb-gutter-md p-gutter-sm rounded bg-wicket-crimson-container text-on-wicket-crimson-container border border-wicket-crimson font-body text-body-sm"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
        {mode === 'signup' && (
          <div className="flex flex-col gap-1">
            <label htmlFor="auth-name" className="font-body text-label-sm text-on-surface">
              Full name <span aria-hidden="true">*</span>
            </label>
            <input
              id="auth-name"
              name="name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aarav Sharma"
              className="control-border min-h-[44px] px-gutter-md rounded bg-surface-container-high border text-on-surface placeholder:text-on-surface-variant text-base"
            />
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label htmlFor="auth-email" className="font-body text-label-sm text-on-surface">
            Email <span aria-hidden="true">*</span>
          </label>
          <input
            id="auth-email"
            name="email"
            type="email"
            required
            autoFocus
            autoComplete="username"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'auth-error' : undefined}
            placeholder="fan@krikbuzz.live"
            className="control-border min-h-[44px] px-gutter-md rounded bg-surface-container-high border text-on-surface placeholder:text-on-surface-variant text-base"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="auth-password" className="font-body text-label-sm text-on-surface">
            Password <span aria-hidden="true">*</span>
          </label>
          <div className="flex items-center gap-gutter-xs">
            <input
              id="auth-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'auth-pwd-hint auth-error' : 'auth-pwd-hint'}
              className="control-border min-h-[44px] flex-1 px-gutter-md rounded bg-surface-container-high border text-on-surface text-base"
            />
            <button
              type="button"
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((v) => !v)}
              className="btn-icon inline-flex items-center justify-center w-[44px] h-[44px] rounded bg-surface-container-high border border-outline text-on-surface-variant"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {showPassword ? 'visibility_off' : 'visibility'}
              </span>
            </button>
          </div>
          <span id="auth-pwd-hint" className="font-body text-body-sm text-on-surface-variant">
            At least 6 characters.
          </span>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="btn-primary min-h-[44px] rounded bg-pitch-emerald text-on-pitch-emerald font-body text-label-lg font-semibold disabled:opacity-60"
        >
          {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
      </form>

      <div className="mt-gutter-md pt-gutter-md border-t border-outline">
        <p className="font-body text-label-sm text-on-surface-variant mb-gutter-sm">
          Quick-fill test accounts:
        </p>
        <div className="grid grid-cols-2 gap-gutter-sm">
          <button
            type="button"
            onClick={() => fillDemo('fan')}
            className="btn-surface min-h-[44px] px-gutter-sm rounded bg-surface-container-high border border-outline text-on-surface font-body text-label-sm"
          >
            Fill Demo Fan
          </button>
          <button
            type="button"
            onClick={() => fillDemo('admin')}
            className="btn-surface min-h-[44px] px-gutter-sm rounded bg-surface-container-high border border-outline text-boundary-amber font-body text-label-sm hover:!border-boundary-amber"
          >
            Fill Admin Referee
          </button>
        </div>
      </div>
    </dialog>
  );
}
