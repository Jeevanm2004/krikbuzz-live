import { useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type { QaEntry } from '../types';

interface AskAiTabProps {
  matchId: string;
  matchShortLabel: string;
}

const PRESET_QUESTIONS = [
  'Who is the top scorer?',
  'Best bowler so far?',
  'Last 2 overs summary?',
  'Current score?'
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function AskAiTab({ matchId, matchShortLabel }: AskAiTabProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [entries, setEntries] = useState<QaEntry[]>([
    {
      id: 'welcome-tip',
      question: `Ask anything about ${matchShortLabel}`,
      answer:
        'Questions are answered strictly from live database stats — batters, bowlers, overs, and run rates. Out-of-scope or future predictions are refused.',
      grounded: true
    }
  ]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const runAsk = async (qText: string) => {
    const clean = qText.trim();
    if (!clean || loading) return;
    setLoading(true);
    setVoiceNote(null);
    try {
      const res = await api.askMatch(matchId, clean);
      setEntries((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          question: clean,
          answer: res.answer,
          grounded: res.grounded
        },
        ...prev.filter((item) => item.id !== 'welcome-tip')
      ]);
      setQuestion('');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Unable to reach Match AI right now (check connection).';
      setEntries((prev) => [
        {
          id: `${Date.now()}-err`,
          question: clean,
          answer: msg,
          grounded: false
        },
        ...prev
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runAsk(question);
  };

  const toggleMic = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNote('Voice input is not supported in this browser; please type your question.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setQuestion(transcript);
          void runAsk(transcript);
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNote('Could not capture voice audio. Please check mic permissions or type below.');
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      setVoiceNote(null);
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNote('Unable to start microphone.');
    }
  };

  return (
    <div className="flex-1 flex flex-col gap-gutter-md">
      {/* Suggested Question Chips (exact Stitch design) */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-wrap gap-gutter-sm" role="group" aria-label="Suggested match questions">
          {PRESET_QUESTIONS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={loading}
              onClick={() => {
                setQuestion(preset);
                void runAsk(preset);
              }}
              className="btn-chip min-h-[44px] px-gutter-md rounded-full bg-surface-container border border-outline text-on-surface font-body text-label-sm disabled:opacity-50"
            >
              {preset}
            </button>
          ))}
        </div>
        {entries.length > 1 && (
          <button
            type="button"
            onClick={() =>
              setEntries([
                {
                  id: 'welcome-tip',
                  question: `Ask anything about ${matchShortLabel}`,
                  answer:
                    'Questions are answered strictly from live database stats — batters, bowlers, overs, and run rates. Out-of-scope or future predictions are refused.',
                  grounded: true
                }
              ])
            }
            className="btn-surface min-h-[44px] px-gutter-md rounded-full border border-outline text-on-surface-variant hover:text-on-surface font-body text-label-sm"
          >
            Clear Q&A
          </button>
        )}
      </div>

      {voiceNote && (
        <div
          role="status"
          className="px-gutter-md py-gutter-xs rounded bg-surface-container border border-outline text-on-surface-variant font-body text-body-sm"
        >
          {voiceNote}
        </div>
      )}

      {/* Q&A Conversation Cards */}
      <section aria-label="Match AI Q&A" className="flex-1 flex flex-col gap-gutter-md">
        {loading && (
          <article
            aria-busy="true"
            className="bg-surface-container border border-outline rounded-md p-gutter-lg animate-pulse flex flex-col gap-2"
          >
            <div className="h-4 w-48 bg-surface-container-high rounded" />
            <div className="h-4 w-full bg-surface-container-high rounded" />
          </article>
        )}

        {entries.map((entry) => (
          <article
            key={entry.id}
            className={`bg-surface-container border rounded-md p-gutter-lg flex flex-col gap-gutter-sm ${
              entry.grounded ? 'border-outline' : 'border-outline-variant'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <h2 className="font-body text-label-lg text-on-surface">{entry.question}</h2>
              {entry.grounded ? (
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-pitch-emerald-container text-on-pitch-emerald-container font-body text-label-sm shrink-0">
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    verified
                  </span>
                  <span>Verified from match data</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-wicket-crimson-container text-on-wicket-crimson-container font-body text-label-sm shrink-0">
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    block
                  </span>
                  <span>Out of scope</span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <p className="font-body text-body-md text-on-surface-variant text-pretty flex-1">
                {entry.answer}
              </p>
              {entry.id !== 'welcome-tip' && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(entry.answer).then(() => {
                      setCopiedId(entry.id);
                      setTimeout(() => setCopiedId((cur) => (cur === entry.id ? null : cur)), 1500);
                    });
                  }}
                  aria-label="Copy answer"
                  className="btn-surface inline-flex items-center gap-1 min-h-[44px] px-gutter-sm rounded border border-outline text-on-surface-variant hover:text-on-surface font-body text-label-sm shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    {copiedId === entry.id ? 'check' : 'content_copy'}
                  </span>
                  <span>{copiedId === entry.id ? 'Copied' : 'Copy'}</span>
                </button>
              )}
            </div>
          </article>
        ))}
      </section>

      {/* Bottom Input with Voice Mic + Ask Button */}
      <form
        onSubmit={handleSubmit}
        className="sticky bottom-0 card-elevated bg-surface-container border border-outline rounded-md p-gutter-sm pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center gap-gutter-sm"
      >
        <label htmlFor="ai-query-input" className="visually-hidden">
          Ask a question about the match
        </label>
        <input
          id="ai-query-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={listening ? 'Listening... speak your question' : 'Ask Match AI anything...'}
          className="control-border min-h-[44px] flex-1 px-gutter-md py-gutter-sm rounded bg-surface-container-high border text-on-surface placeholder:text-on-surface-variant font-body text-base"
        />
        <button
          id="voice-mic-btn"
          type="button"
          onClick={toggleMic}
          aria-label="Voice query"
          aria-pressed={listening}
          className={`btn-icon inline-flex items-center justify-center w-[44px] h-[44px] rounded border border-outline shrink-0 ${
            listening
              ? 'bg-pitch-emerald text-on-pitch-emerald animate-pulse'
              : 'bg-surface-container-high text-on-surface'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            mic
          </span>
        </button>
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="btn-primary inline-flex items-center justify-center min-h-[44px] px-gutter-md rounded bg-pitch-emerald text-on-pitch-emerald font-body text-label-lg font-semibold shrink-0 disabled:opacity-50"
        >
          <span>{loading ? '...' : 'Ask'}</span>
        </button>
      </form>
    </div>
  );
}
