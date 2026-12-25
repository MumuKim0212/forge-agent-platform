/**
 * What this browser keeps for its user between visits. Storage can be blocked or full: then nothing is
 * kept, and the page that asked works as on a first visit.
 */
export function readKept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** `null` forgets it. */
export function keep(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Nothing is kept: see above.
  }
}
