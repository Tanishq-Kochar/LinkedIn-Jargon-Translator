import React, { useState } from 'react';
import type {
  TranslatePostMessage,
  TranslatePostResponse,
  TranslationResult,
} from '@/utils/types';

interface RealityCheckWidgetProps {
  getPostText: () => string;
}

type WidgetStatus = 'idle' | 'loading' | 'success' | 'error';

function getCringeSeverity(score: number): {
  level: 'low' | 'medium' | 'high';
  label: string;
} {
  if (score <= 30) {
    return { level: 'low', label: 'Grounded' };
  }
  if (score <= 65) {
    return { level: 'medium', label: 'Mildly Cringe' };
  }
  return { level: 'high', label: 'Peak Cringe' };
}

export const RealityCheckWidget: React.FC<RealityCheckWidgetProps> = ({
  getPostText,
}) => {
  const [status, setStatus] = useState<WidgetStatus>('idle');
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [wasCached, setWasCached] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isCollapsed, setIsCollapsed] = useState(false);

  const runTranslation = async (bypassCache = false) => {
    const postText = getPostText();
    if (!postText || postText.length < 40) {
      setStatus('error');
      setErrorMessage('Could not extract enough post text to analyze.');
      return;
    }

    setStatus('loading');
    setErrorMessage('');
    setIsCollapsed(false);

    const message: TranslatePostMessage = {
      type: 'TRANSLATE_POST',
      payload: {
        text: postText,
        bypassCache,
      },
    };

    try {
      const response = (await chrome.runtime.sendMessage(
        message,
      )) as TranslatePostResponse | undefined;

      if (!response) {
        setStatus('error');
        setErrorMessage(
          'Extension background service did not respond. Please refresh the page.',
        );
        return;
      }

      if (!response.ok) {
        setStatus('error');
        setErrorMessage(response.error);
        return;
      }

      setResult(response.data);
      setWasCached(response.cached);
      setStatus('success');
    } catch {
      setStatus('error');
      setErrorMessage(
        'Extension context was invalidated. Reload this LinkedIn tab and try again.',
      );
    }
  };

  if (status === 'idle') {
    return (
      <div className="ljt-root">
        <button
          type="button"
          className="ljt-pill-btn"
          onClick={() => void runTranslation(false)}
        >
          <svg
            className="ljt-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M10 2.5L12.1 7.4L17.5 8L13.4 11.5L14.6 16.8L10 14L5.4 16.8L6.6 11.5L2.5 8L7.9 7.4L10 2.5Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>Translate to Reality</span>
        </button>
      </div>
    );
  }

  if (status === 'loading') {
    return (
      <div className="ljt-root">
        <div
          className="ljt-card ljt-card--loading"
          role="status"
          aria-live="polite"
        >
          <div className="ljt-card-header">
            <div className="ljt-brand">
              <span className="ljt-dot ljt-dot--pulse" />
              <span className="ljt-title">Decoding Corporate Jargon...</span>
            </div>
            <div className="ljt-skeleton ljt-skeleton--badge" />
          </div>
          <div className="ljt-skeleton-body">
            <div className="ljt-skeleton ljt-skeleton--line" />
            <div className="ljt-skeleton ljt-skeleton--line ljt-skeleton--short" />
            <div className="ljt-skeleton ljt-skeleton--roast" />
            <div className="ljt-skeleton-chips">
              <div className="ljt-skeleton ljt-skeleton--chip" />
              <div className="ljt-skeleton ljt-skeleton--chip" />
              <div className="ljt-skeleton ljt-skeleton--chip" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="ljt-root">
        <div className="ljt-card ljt-card--error" role="alert">
          <div className="ljt-card-header">
            <div className="ljt-brand">
              <span className="ljt-dot ljt-dot--error" />
              <span className="ljt-title">Reality Check Failed</span>
            </div>
            <button
              type="button"
              className="ljt-retry-btn"
              onClick={() => void runTranslation(true)}
            >
              Retry
            </button>
          </div>
          <p className="ljt-error-text">{errorMessage}</p>
        </div>
      </div>
    );
  }

  if (!result) {
    return null;
  }

  const severity = getCringeSeverity(result.cringe_score);

  return (
    <div className="ljt-root">
      <div className="ljt-card">
        <div className="ljt-card-header">
          <div className="ljt-brand">
            <span className="ljt-title">Reality Check</span>
            {wasCached && (
              <span className="ljt-cached-tag" title="Served from local cache">
                Cached
              </span>
            )}
          </div>

          <div className="ljt-header-actions">
            <span
              className={`ljt-score-badge ljt-score-badge--${severity.level}`}
              title={`Cringe-O-Meter: ${result.cringe_score}/100 (${severity.label})`}
            >
              <span className="ljt-score-value">{result.cringe_score}</span>
              <span className="ljt-score-max">/100</span>
              <span className="ljt-score-sep">·</span>
              <span className="ljt-score-label">{severity.label}</span>
            </span>

            <button
              type="button"
              className="ljt-toggle-btn"
              onClick={() => setIsCollapsed((prev) => !prev)}
              aria-expanded={!isCollapsed}
              aria-label={
                isCollapsed ? 'Expand Reality Check' : 'Collapse Reality Check'
              }
            >
              <svg
                className={`ljt-chevron ${isCollapsed ? 'ljt-chevron--collapsed' : ''}`}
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
          </div>
        </div>

        {!isCollapsed && (
          <div className="ljt-card-body">
            <div className="ljt-section">
              <div className="ljt-section-label">Plain English</div>
              <p className="ljt-translation">{result.plain_english}</p>
            </div>

            <div className="ljt-roast-box">
              <div className="ljt-roast-label">Real Intent</div>
              <p className="ljt-roast-text">&ldquo;{result.one_line_roast}&rdquo;</p>
            </div>

            {result.buzzwords_detected.length > 0 && (
              <div className="ljt-chips" aria-label="Detected buzzwords">
                {result.buzzwords_detected.map((word) => (
                  <span key={word} className="ljt-chip">
                    #{word.replace(/\s+/g, '')}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
