import ReactDOM from 'react-dom/client';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { RealityCheckWidget } from '@/components/RealityCheckWidget';
import '@/assets/content.css';

const POST_CONTAINER_SELECTORS = [
  '.feed-shared-update-v2',
  'div[data-urn^="urn:li:activity:"]',
  'div[data-id^="urn:li:activity:"]',
  'article[data-urn]',
];

const POST_CONTAINER_SELECTOR = POST_CONTAINER_SELECTORS.join(', ');

const POST_BODY_SELECTORS = [
  '.feed-shared-update-v2__description',
  '.update-components-text',
  '.feed-shared-text',
  '[data-test-id="main-feed-activity-card__commentary"]',
  '.feed-shared-inline-show-more-text',
];

const MIN_POST_LENGTH = 40;
const OBSERVER_DEBOUNCE_MS = 400;
const WIDGET_TAG = 'ljt-reality-check';

function findPostBody(postElement: Element): Element | null {
  for (const selector of POST_BODY_SELECTORS) {
    const candidates = postElement.querySelectorAll(selector);
    for (const candidate of candidates) {
      // Ensure this body belongs directly to this post and not a nested repost container
      const closestPost = candidate.closest(POST_CONTAINER_SELECTOR);
      if (closestPost === postElement) {
        return candidate;
      }
    }
  }
  return null;
}

function extractCleanPostText(bodyElement: Element): string {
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
}

export default defineContentScript({
  matches: ['https://www.linkedin.com/*'],
  cssInjectionMode: 'ui',

  async main(ctx: ContentScriptContext) {
    const processedPosts = new WeakSet<Element>();
    let debounceTimer: number | undefined;

    const mountWidgetForPost = async (
      postElement: Element,
      bodyElement: Element,
    ) => {
      try {
        const ui = await createShadowRootUi(ctx, {
          name: WIDGET_TAG,
          position: 'inline',
          anchor: bodyElement,
          append: 'after',
          onMount: (container) => {
            const mountNode = document.createElement('div');
            container.appendChild(mountNode);
            const root = ReactDOM.createRoot(mountNode);
            root.render(
              <RealityCheckWidget
                getPostText={() => extractCleanPostText(bodyElement)}
              />,
            );
            return root;
          },
          onRemove: (root) => {
            root?.unmount();
          },
        });

        ui.mount();
      } catch {
        // Ignore transient DOM detachment errors during fast SPA navigation
      }
    };

    const scanFeed = () => {
      const postElements = document.querySelectorAll(POST_CONTAINER_SELECTOR);

      postElements.forEach((postElement) => {
        if (processedPosts.has(postElement)) {
          return;
        }

        // Skip nested repost containers to prevent duplicate buttons
        if (postElement.parentElement?.closest(POST_CONTAINER_SELECTOR)) {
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
    };

    const scheduleScan = () => {
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = undefined;
        scanFeed();
      }, OBSERVER_DEBOUNCE_MS);
    };

    // Initial scan for posts already rendered
    scanFeed();

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0) {
          scheduleScan();
          break;
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    ctx.onInvalidated(() => {
      observer.disconnect();
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer);
      }
    });
  },
});
