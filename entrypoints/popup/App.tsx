import React, { useEffect, useState } from 'react';
import { DEMO_SAMPLES, type DemoSample } from '@/utils/demoSamples';
import {
  downloadRealityReceiptPng,
  formatRoastForClipboard,
  getCringeSeverity,
} from '@/utils/receipt';
import {
  clearTranslationCache,
  getCacheCount,
  getSessionStats,
  getSettings,
  MAX_CACHE_ENTRIES,
  resetSessionStats,
  saveSettings,
  STORAGE_KEYS,
} from '@/utils/storage';
import {
  DEFAULT_SESSION_STATS,
  DEFAULT_SETTINGS,
  type GeminiModel,
  type RoastTone,
  type SessionCringeStats,
  type TestApiKeyMessage,
  type TestApiKeyResponse,
} from '@/utils/types';

interface ToneOption {
  value: RoastTone;
  label: string;
  hint: string;
}

const TONE_OPTIONS: ToneOption[] = [
  {
    value: 'mild',
    label: 'Mild & Dry',
    hint: 'Understated wit, gentle corporate translation',
  },
  {
    value: 'brutal',
    label: 'Brutal Reality',
    hint: 'Unfiltered truth on humblebrags & broetry',
  },
  {
    value: 'hr',
    label: 'Passive-Aggressive HR',
    hint: 'Weaponized politeness & corporate-speak',
  },
];

const MODEL_OPTIONS: Array<{ value: GeminiModel; label: string; hint: string }> =
  [
    {
      value: 'gemini-3.5-flash-lite',
      label: 'gemini-3.5-flash-lite',
      hint: 'Default · Fast & high free-tier quota',
    },
    {
      value: 'gemini-3.6-flash',
      label: 'gemini-3.6-flash',
      hint: 'Balanced · Great wit & speed',
    },
    {
      value: 'gemini-3.8-flash',
      label: 'gemini-3.8-flash',
      hint: 'Smartest · Best nuance & roasts',
    },
  ];

export function App() {
  const [apiKey, setApiKey] = useState(DEFAULT_SETTINGS.apiKey);
  const [model, setModel] = useState<GeminiModel>(DEFAULT_SETTINGS.model);
  const [roastTone, setRoastTone] = useState<RoastTone>(
    DEFAULT_SETTINGS.roastTone,
  );
  const [showKey, setShowKey] = useState(false);

  const [cacheCount, setCacheCount] = useState(0);
  const [sessionStats, setSessionStats] = useState<SessionCringeStats>(
    DEFAULT_SESSION_STATS,
  );
  const [isLoading, setIsLoading] = useState(true);

  const [isTesting, setIsTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);

  const [demoOpen, setDemoOpen] = useState(false);
  const [activeSample, setActiveSample] = useState<DemoSample | null>(null);
  const [demoCopied, setDemoCopied] = useState(false);
  const [demoSavingPng, setDemoSavingPng] = useState(false);
  const [demoSavedPng, setDemoSavedPng] = useState(false);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      try {
        const [settings, count, stats] = await Promise.all([
          getSettings(),
          getCacheCount(),
          getSessionStats(),
        ]);

        if (!active) return;
        setApiKey(settings.apiKey);
        setModel(settings.model);
        setRoastTone(settings.roastTone);
        setCacheCount(count);
        setSessionStats(stats);
      } catch {
        // Fall back to defaults if storage hydration fails
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void hydrate();

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'local') return;
      if (changes[STORAGE_KEYS.STATS]) {
        void getSessionStats()
          .then((stats) => {
            if (active) setSessionStats(stats);
          })
          .catch(() => {});
      }
      if (changes[STORAGE_KEYS.CACHE]) {
        void getCacheCount()
          .then((count) => {
            if (active) setCacheCount(count);
          })
          .catch(() => {});
      }
    };

    chrome.storage?.onChanged?.addListener(handleStorageChange);

    return () => {
      active = false;
      chrome.storage?.onChanged?.removeListener(handleStorageChange);
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMessage(null);

    try {
      const saved = await saveSettings({
        apiKey,
        model,
        roastTone,
      });
      setApiKey(saved.apiKey);
      setSaveMessage('Settings saved successfully.');

      window.setTimeout(() => {
        setSaveMessage((current) =>
          current === 'Settings saved successfully.' ? null : current,
        );
      }, 3000);
    } catch {
      setSaveMessage('Failed to save settings to local storage.');
    }
  };

  const handleTestKey = async () => {
    setTestFeedback(null);
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setTestFeedback({
        ok: false,
        text: 'Enter a Gemini API key before testing.',
      });
      return;
    }

    setIsTesting(true);
    const message: TestApiKeyMessage = {
      type: 'TEST_API_KEY',
      payload: {
        apiKey: trimmed,
        model,
      },
    };

    try {
      const response = (await chrome.runtime.sendMessage(
        message,
      )) as TestApiKeyResponse | undefined;

      if (!response) {
        setTestFeedback({
          ok: false,
          text: 'Background service worker did not respond.',
        });
      } else if (response.ok) {
        setTestFeedback({ ok: true, text: response.message });
      } else {
        setTestFeedback({ ok: false, text: response.error });
      }
    } catch {
      setTestFeedback({
        ok: false,
        text: 'Failed to communicate with the background worker.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleClearCache = async () => {
    try {
      await clearTranslationCache();
      setCacheCount(0);
      setCacheMessage('Cache cleared.');
      window.setTimeout(() => {
        setCacheMessage((current) =>
          current === 'Cache cleared.' ? null : current,
        );
      }, 2500);
    } catch {
      setCacheMessage('Could not clear cache.');
    }
  };

  const handleResetStats = async () => {
    try {
      await resetSessionStats();
      setSessionStats({ ...DEFAULT_SESSION_STATS });
    } catch {
      // Ignore storage reset error
    }
  };

  const handleSelectDemo = (sample: DemoSample) => {
    setActiveSample(sample);
    setDemoCopied(false);
    setDemoSavedPng(false);
  };

  const handleCopyDemoRoast = async () => {
    if (!activeSample || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(
        formatRoastForClipboard(activeSample.result),
      );
      setDemoCopied(true);
      window.setTimeout(() => setDemoCopied(false), 2000);
    } catch {
      // Ignore clipboard permission failures
    }
  };

  const handleSaveDemoReceipt = async () => {
    if (!activeSample || demoSavingPng) return;
    setDemoSavingPng(true);
    try {
      await downloadRealityReceiptPng(activeSample.result);
      setDemoSavedPng(true);
      window.setTimeout(() => setDemoSavedPng(false), 2000);
    } catch {
      // Ignore transient canvas export errors
    } finally {
      setDemoSavingPng(false);
    }
  };

  const activeDemoSeverity = activeSample
    ? getCringeSeverity(activeSample.result.cringe_score)
    : null;

  const avgCringeScore =
    sessionStats.postsDecoded > 0
      ? Math.round(sessionStats.totalCringeScore / sessionStats.postsDecoded)
      : null;
  const avgSeverity =
    avgCringeScore !== null ? getCringeSeverity(avgCringeScore) : null;

  return (
    <div className="popup-shell">
      <header className="popup-header">
        <div className="popup-logo" aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="none">
            <path
              d="M10 2.5L12.1 7.4L17.5 8L13.4 11.5L14.6 16.8L10 14L5.4 16.8L6.6 11.5L2.5 8L7.9 7.4L10 2.5Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div>
          <h1 className="popup-title">LinkedIn Jargon Translator</h1>
          <p className="popup-subtitle">&amp; Cringe-O-Meter</p>
        </div>
      </header>

      {/* Feed Toxicity Meter */}
      <section className="toxicity-card" aria-label="Feed Toxicity Meter">
        <div className="toxicity-header">
          <span className="toxicity-title">Feed Toxicity Meter</span>
          <button
            type="button"
            className="link-btn toxicity-reset"
            onClick={() => void handleResetStats()}
            disabled={isLoading || sessionStats.postsDecoded === 0}
          >
            Reset
          </button>
        </div>

        <div className="toxicity-grid">
          <div className="toxicity-metric">
            <span className="toxicity-label">Posts Decoded</span>
            <span className="toxicity-value">{sessionStats.postsDecoded}</span>
          </div>

          <div className="toxicity-metric">
            <span className="toxicity-label">Avg Cringe Score</span>
            <span
              className={`toxicity-value ${avgSeverity ? `toxicity-value--${avgSeverity.level}` : 'toxicity-value--empty'}`}
            >
              {avgCringeScore !== null ? (
                <>
                  {avgCringeScore}
                  <span className="toxicity-max">/100</span>
                </>
              ) : (
                '—'
              )}
            </span>
          </div>
        </div>
      </section>

      <form className="popup-form" onSubmit={(e) => void handleSave(e)}>
        {/* API Key Section */}
        <section className="field-group">
          <div className="field-label-row">
            <label className="field-label" htmlFor="gemini-api-key">
              Gemini API Key (BYOK)
            </label>
            <button
              type="button"
              className="link-btn"
              onClick={() => setShowKey((prev) => !prev)}
            >
              {showKey ? 'Hide' : 'Show'}
            </button>
          </div>

          <div className="api-key-row">
            <input
              id="gemini-api-key"
              type={showKey ? 'text' : 'password'}
              className="text-input"
              placeholder="AIza..."
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setTestFeedback(null);
              }}
              autoComplete="off"
              spellCheck={false}
              disabled={isLoading}
            />
            <button
              type="button"
              className="secondary-btn"
              onClick={() => void handleTestKey()}
              disabled={isLoading || isTesting}
            >
              {isTesting ? 'Testing...' : 'Test Key'}
            </button>
          </div>

          {testFeedback && (
            <p
              className={`feedback-text ${testFeedback.ok ? 'feedback-text--ok' : 'feedback-text--err'}`}
              role="status"
            >
              {testFeedback.text}
            </p>
          )}
        </section>

        {/* Roast Intensity Section */}
        <section className="field-group">
          <span className="field-label">Roast Intensity</span>
          <div className="tone-list" role="radiogroup" aria-label="Roast Intensity">
            {TONE_OPTIONS.map((option) => {
              const selected = roastTone === option.value;
              return (
                <label
                  key={option.value}
                  className={`tone-card ${selected ? 'tone-card--selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="roastTone"
                    value={option.value}
                    checked={selected}
                    onChange={() => setRoastTone(option.value)}
                    className="sr-only"
                    disabled={isLoading}
                  />
                  <span className="tone-radio" aria-hidden="true" />
                  <span className="tone-copy">
                    <span className="tone-name">{option.label}</span>
                    <span className="tone-hint">{option.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Model Selector Section */}
        <section className="field-group">
          <label className="field-label" htmlFor="gemini-model">
            Gemini Model
          </label>
          <select
            id="gemini-model"
            className="select-input"
            value={model}
            onChange={(e) => setModel(e.target.value as GeminiModel)}
            disabled={isLoading}
          >
            {MODEL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} ({opt.hint})
              </option>
            ))}
          </select>
        </section>

        {/* Save Button & Confirmation */}
        <div className="save-row">
          <button type="submit" className="primary-btn" disabled={isLoading}>
            Save Settings
          </button>
          {saveMessage && (
            <p className="feedback-text feedback-text--ok save-feedback" role="status">
              {saveMessage}
            </p>
          )}
        </div>
      </form>

      {/* Offline Demo Playground */}
      <section className="demo-panel" aria-label="Offline Demo Playground">
        <button
          type="button"
          className="demo-toggle"
          onClick={() => setDemoOpen((prev) => !prev)}
          aria-expanded={demoOpen}
        >
          <span className="demo-toggle-left">
            <span className="demo-badge">DEMO</span>
            <span className="demo-toggle-label">
              Try Demo Mode (No API Key)
            </span>
          </span>
          <svg
            className={`demo-chevron ${demoOpen ? 'demo-chevron--open' : ''}`}
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4 6L8 10L12 6"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {demoOpen && (
          <div className="demo-body">
            <p className="demo-hint">
              Pick a classic LinkedIn post to preview the Reality Check card
              offline:
            </p>
            <div className="demo-sample-list">
              {DEMO_SAMPLES.map((sample) => {
                const isSelected = activeSample?.id === sample.id;
                return (
                  <button
                    key={sample.id}
                    type="button"
                    className={`demo-sample-btn ${isSelected ? 'demo-sample-btn--active' : ''}`}
                    onClick={() => handleSelectDemo(sample)}
                  >
                    <span className="demo-sample-title">{sample.title}</span>
                    <span className="demo-sample-meta">{sample.author}</span>
                  </button>
                );
              })}
            </div>

            {activeSample && activeDemoSeverity && (
              <div className="demo-card" role="region" aria-label="Demo Reality Check preview">
                <div className="demo-card-header">
                  <span className="demo-card-title">Reality Check</span>
                  <span
                    className={`demo-score-badge demo-score-badge--${activeDemoSeverity.level}`}
                  >
                    {activeSample.result.cringe_score}/100 ·{' '}
                    {activeDemoSeverity.label}
                  </span>
                </div>

                <div className="demo-section">
                  <span className="demo-section-label">Plain English</span>
                  <p className="demo-translation">
                    {activeSample.result.plain_english}
                  </p>
                </div>

                <div className="demo-roast-box">
                  <span className="demo-roast-label">Real Intent</span>
                  <p className="demo-roast-text">
                    &ldquo;{activeSample.result.one_line_roast}&rdquo;
                  </p>
                </div>

                <div className="demo-chips" aria-label="Detected buzzwords">
                  {activeSample.result.buzzwords_detected.map((word) => (
                    <span key={word} className="demo-chip">
                      #{word.replace(/\s+/g, '')}
                    </span>
                  ))}
                </div>

                <div className="demo-actions">
                  <button
                    type="button"
                    className={`demo-action-btn ${demoCopied ? 'demo-action-btn--ok' : ''}`}
                    onClick={() => void handleCopyDemoRoast()}
                  >
                    {demoCopied ? 'Copied!' : 'Copy Roast'}
                  </button>
                  <button
                    type="button"
                    className={`demo-action-btn demo-action-btn--primary ${demoSavedPng ? 'demo-action-btn--ok' : ''}`}
                    onClick={() => void handleSaveDemoReceipt()}
                    disabled={demoSavingPng}
                  >
                    {demoSavingPng
                      ? 'Saving...'
                      : demoSavedPng
                        ? 'Receipt Saved!'
                        : 'Save Receipt PNG'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Keyboard Shortcut Hint */}
      <div className="shortcut-bar">
        <span className="shortcut-label">Translate top visible post</span>
        <kbd className="shortcut-kbd">Alt+Shift+T</kbd>
      </div>

      {/* Cache Section */}
      <footer className="cache-bar">
        <div className="cache-info">
          <span className="cache-label">Cached Translations</span>
          <span className="cache-count">
            {cacheCount} / {MAX_CACHE_ENTRIES}
          </span>
        </div>
        <button
          type="button"
          className="danger-btn"
          onClick={() => void handleClearCache()}
          disabled={isLoading || cacheCount === 0}
        >
          Clear Cache
        </button>
      </footer>

      {cacheMessage && (
        <p className="feedback-text feedback-text--ok cache-feedback" role="status">
          {cacheMessage}
        </p>
      )}
    </div>
  );
}

export default App;
