'use client';

import { useEffect, useState } from 'react';

/**
 * A "busy" flag for a button that starts a request and then navigates away.
 *
 * With `cacheComponents`, Next.js keeps a page's state when you leave it (React
 * Activity), and the browser's back/forward cache does the same after a full page
 * load. A plain `useState` flag set before navigating therefore comes back still
 * `true`, and the button stays stuck on its spinner. This flag clears itself when
 * the page is hidden and when the browser restores it from the back/forward cache.
 */
export function usePending(): [boolean, (pending: boolean) => void] {
  const [pending, setPending] = useState(false);

  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) setPending(false);
    }
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      // Runs when Next.js hides this page after a navigation.
      setPending(false);
    };
  }, []);

  return [pending, setPending];
}
