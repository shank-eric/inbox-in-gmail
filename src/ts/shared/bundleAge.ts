import { ageText } from './bundling.js';
import { isStopped } from './lifecycle.js';

const REFRESH_MS = 60 * 1000;

// writes the text node's data, not its children: the list observers watch childList only, so no pass runs
export const startBundleAgeTimer = () => {
  const timer = setInterval(() => {
    if (isStopped()) {
      clearInterval(timer);
      return;
    }
    document.querySelectorAll<HTMLElement>('.bundle-age[data-since]').forEach(span => {
      const text = ageText(Number(span.dataset.since), Date.now());
      if (text && span.firstChild?.nodeType === Node.TEXT_NODE && span.textContent !== text) {
        (span.firstChild as Text).data = text;
      }
    });
  }, REFRESH_MS);
};
