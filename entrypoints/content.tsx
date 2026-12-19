import ReactDOM from 'react-dom/client';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { RealityCheckWidget } from '@/components/RealityCheckWidget';
import type { RuntimeMessage } from '@/utils/types';
import '@/assets/content.css';

const SPECIFIC_POST_SELECTORS = [
  '[data-view-name="feed-full-update"]',
  '.feed-shared-update-v2',
  'div[data-urn^="urn:li:activity:"]',
  'div[data-id^="urn:li:activity:"]',
  'article[data-urn]',
];

const SPECIFIC_POST_SELECTOR = SPECIFIC_POST_SELECTORS.join(', ');

const FALLBACK_POST_SELECTOR = '[data-testid="mainFeed"] [role="listitem"]';

const POST_CONTAINER_SELECTOR = `${SPECIFIC_POST_SELECTOR}, ${FALLBACK_POST_SELECTOR}`;

const POST_BODY_SELECTORS = [
  '[data-view-name="feed-commentary"]',
  '.feed-shared-update-v2__description',
  '.update-components-text',
  '.feed-shared-text',
  '[data-test-id="main-feed-activity-card__commentary"]',
  '.feed-shared-inline-show-more-text',
  '[data-testid="expandable-text-box"]',
];

const COMMENT_CONTAINER_SELECTOR = [
  '.comments-comment-item',
  '.comments-comment-entity',
  '[data-view-name*="comment-item" i]',
  '[data-view-name="comment-commentary"]',
].join(', ');

const MIN_POST_LENGTH = 40;
const OBSERVER_DEBOUNCE_MS = 400;
const WIDGET_TAG = 'ljt-reality-check';

/**
 * Locate the primary text body element belonging directly to a LinkedIn post container,
 * ignoring comment threads and text containers nested inside embedded reposts.
 */
function findPostBody(postElement: Element | null): Element | null {
  if (!postElement || !postElement.isConnected) {
    return null;
  }

  for (const selector of POST_BODY_SELECTORS) {
    let candidates: NodeListOf<Element>;
    try {
      candidates = postElement.querySelectorAll(selector);
    } catch {
      continue;
    }

    for (const candidate of candidates) {
      if (candidate.closest(COMMENT_CONTAINER_SELECTOR)) {
        continue;
      }

      // Ensure this body belongs directly to this post and not a nested repost container
      const closestSpecific = candidate.closest(SPECIFIC_POST_SELECTOR);
      if (closestSpecific && closestSpecific !== postElement) {
        continue;
      }

      const closestPost = candidate.closest(POST_CONTAINER_SELECTOR);
      if (closestPost === postElement && candidate.parentNode) {
        return candidate;
      }
    }
  }
  return null;
}

function getAnchorElement(bodyElement: Element, postElement: Element): Element {
  if (
    bodyElement.tagName === 'SPAN' &&
    bodyElement.parentElement &&
    bodyElement.parentElement !== postElement
  ) {
    return bodyElement.parentElement;
  }
  return bodyElement;
}

/**
 * Clone a post body node, strip screen-reader duplicates and "see more" controls,
 * and return whitespace-normalized plain text.
 */
function extractCleanPostText(bodyElement: Element | null): string {
  if (!bodyElement || !bodyElement.isConnected) {
    return '';
  }

  try {
    const clone = bodyElement.cloneNode(true) as HTMLElement;

    // Strip screen-reader-only duplicates and "...see more" controls
    const removable = clone.querySelectorAll(
      '.visually-hidden, button, [aria-hidden="true"]',
    );
    removable.forEach((node) => node.remove());

    const rawText = clone.textContent ?? '';
    return rawText
      .replace(/\bhashtag#/gi, '#')
      .replace(/\u2026?\s*see more$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

export default defineContentScript({
  matches: ['https://www.linkedin.com/*', 'https://linkedin.com/*'],
  cssInjectionMode: 'ui',

  async main(ctx: ContentScriptContext) {
    const processedPosts = new WeakSet<Element>();
    const postTriggers = new WeakMap<Element, () => void>();
    let debounceTimer: number | undefined;

    const mountWidgetForPost = async (
      postElement: Element,
      bodyElement: Element,
    ) => {
      const anchorElement = getAnchorElement(bodyElement, postElement);
      if (
        ctx.isInvalid ||
        !postElement.isConnected ||
        !bodyElement.isConnected ||
        !anchorElement.isConnected ||
        !anchorElement.parentNode
      ) {
        return;
      }

      try {
        const ui = await createShadowRootUi(ctx, {
          name: WIDGET_TAG,
          position: 'inline',
          anchor: anchorElement,
          append: 'after',
          onMount: (container) => {
            const mountNode = document.createElement('div');
            container.appendChild(mountNode);
            const root = ReactDOM.createRoot(mountNode);
            root.render(
              <RealityCheckWidget
                getPostText={() => extractCleanPostText(bodyElement)}
                registerTrigger={(trigger) => {
                  postTriggers.set(postElement, trigger);
                }}
              />,
            );
            return root;
          },
          onRemove: (root) => {
            postTriggers.delete(postElement);
            root?.unmount();
          },
        });

        if (ctx.isInvalid || !bodyElement.isConnected) {
          return;
        }

        ui.mount();
      } catch {
        // Ignore transient DOM detachment errors during fast SPA navigation
      }
    };

    const scanFeed = () => {
      if (ctx.isInvalid || !document.body) {
        return;
      }

      try {
        const postElements = document.querySelectorAll(POST_CONTAINER_SELECTOR);

        postElements.forEach((postElement) => {
          if (!postElement.isConnected || processedPosts.has(postElement)) {
            return;
          }

          // If this is a generic listitem wrapper containing a more specific post card,
          // let the inner specific post card own the widget instead.
          if (
            postElement.matches(FALLBACK_POST_SELECTOR) &&
            !postElement.matches(SPECIFIC_POST_SELECTOR) &&
            postElement.querySelector(SPECIFIC_POST_SELECTOR)
          ) {
            processedPosts.add(postElement);
            return;
          }

          // Skip nested repost containers to prevent duplicate buttons
          if (postElement.parentElement?.closest(SPECIFIC_POST_SELECTOR)) {
            processedPosts.add(postElement);
            return;
          }

          // Guard against already-mounted shadow host inside this post
          if (postElement.querySelector(WIDGET_TAG)) {
            processedPosts.add(postElement);
            return;
          }

          const bodyElement = findPostBody(postElement);
          if (!bodyElement) {
            return;
          }

          const text = extractCleanPostText(bodyElement);
          if (text.length < MIN_POST_LENGTH) {
            return;
          }

          processedPosts.add(postElement);
          void mountWidgetForPost(postElement, bodyElement);
        });
      } catch {
        // Never allow DOM scan errors to disrupt LinkedIn's host page
      }
    };

    const scheduleScan = () => {
      if (ctx.isInvalid) {
        return;
      }
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = undefined;
        scanFeed();
      }, OBSERVER_DEBOUNCE_MS);
    };

    const observer = new MutationObserver((mutations) => {
      if (ctx.isInvalid) {
        observer.disconnect();
        return;
      }
      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0) {
          scheduleScan();
          break;
        }
      }
    });

    const startObserving = () => {
      if (ctx.isInvalid) {
        return;
      }
      const observeTarget = document.body ?? document.documentElement;
      if (!observeTarget) {
        return;
      }
      scanFeed();
      observer.observe(observeTarget, {
        childList: true,
        subtree: true,
      });
    };

    const translateFirstVisiblePost = () => {
      if (ctx.isInvalid) {
        return;
      }

      scanFeed();

      try {
        const viewportHeight = window.innerHeight || 0;
        const postElements = Array.from(
          document.querySelectorAll(POST_CONTAINER_SELECTOR),
        );

        let bestPost: Element | null = null;
        let bestScore = Number.POSITIVE_INFINITY;

        for (const postElement of postElements) {
          if (!postElement.isConnected || !postTriggers.has(postElement)) {
            continue;
          }

          const rect = postElement.getBoundingClientRect();
          if (rect.height <= 0 || rect.bottom <= 0 || rect.top >= viewportHeight) {
            continue;
          }

          // Prefer the first post starting inside the viewport; fall back to the top-most intersecting post
          const score = rect.top >= 0 ? rect.top : Math.abs(rect.top) + 10000;
          if (score < bestScore) {
            bestScore = score;
            bestPost = postElement;
          }
        }

        if (bestPost) {
          const trigger = postTriggers.get(bestPost);
          if (trigger) {
            trigger();
            const widgetEl = bestPost.querySelector(WIDGET_TAG);
            widgetEl?.scrollIntoView({
              behavior: 'smooth',
              block: 'nearest',
            });
          }
        }
      } catch {
        // Ignore transient viewport lookup errors
      }
    };

    const handleRuntimeMessage = (message: RuntimeMessage) => {
      if (message && message.type === 'TRANSLATE_TOP_POST') {
        translateFirstVisiblePost();
      }
    };

    chrome.runtime?.onMessage?.addListener(handleRuntimeMessage);

    if (document.body) {
      startObserving();
    } else {
      window.addEventListener('DOMContentLoaded', startObserving, {
        once: true,
      });
    }

    ctx.onInvalidated(() => {
      observer.disconnect();
      chrome.runtime?.onMessage?.removeListener(handleRuntimeMessage);
      window.removeEventListener('DOMContentLoaded', startObserving);
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer);
        debounceTimer = undefined;
      }
    });
  },
});
