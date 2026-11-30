/**
 * Frontend date formatter utility
 * Handles various timestamp formats and ensures proper timezone display
 */

export interface Timestamp {
  seconds: number;
  nanoseconds?: number;
}

/**
 * Formats a timestamp to a readable date string
 * @param timestamp - Can be a string, number, Date, or Timestamp object
 * @returns Formatted date string
 */
export const formatTimestamp = (timestamp: string | number | Date | Timestamp | null | undefined): string => {
  if (!timestamp) {
    return 'Unknown date';
  }

  let date: Date;

  try {
    // Handle different timestamp formats
    if (typeof timestamp === 'string') {
      // Parse first, and only fall back to echoing the string when it is not a
      // real timestamp. The previous version short-circuited on any string
      // containing "at"/"GMT"/"AM"/"PM" — which the API's own UTC display
      // strings all do — so server-rendered UTC was passed through to the user
      // untouched instead of being converted to their local time.
      date = new Date(timestamp);
      if (isNaN(date.getTime())) return timestamp;
    } else if (typeof timestamp === 'number') {
      // Handle Unix timestamp (seconds or milliseconds)
      date = new Date(timestamp > 1000000000000 ? timestamp : timestamp * 1000);
    } else if (timestamp instanceof Date) {
      date = timestamp;
    } else if (typeof timestamp === 'object' && 'seconds' in timestamp) {
      // Handle Firebase Timestamp format
      date = new Date(timestamp.seconds * 1000);
    } else {
      // Fallback
      date = new Date(timestamp);
    }

    // Check if date is valid
    if (isNaN(date.getTime())) {
      return 'Invalid date';
    }

    // Format the date using user's local timezone
    return date.toLocaleString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short'
    });

  } catch (error) {
    console.error('Error formatting timestamp:', error, timestamp);
    return 'Invalid date';
  }
};

/**
 * The timestamp fields the API returns for a scanned contact.
 *
 * `createdAtISO` / `createdAtMs` are the absolute instant and are what should
 * be rendered from. `createdAt` is the legacy server-rendered UTC display
 * string, kept only as a last-resort fallback for cached/older payloads.
 */
export interface ScanTimestampSource {
  createdAtISO?: string | null;
  createdAtMs?: number | null;
  createdAt?: string | number | Date | Timestamp | null;
  /** IANA zone the scan happened in, e.g. "Africa/Johannesburg". */
  scanTimeZone?: string | null;
}

/**
 * Pick the most reliable instant available, newest contract first.
 * Falling through this order means a contact saved before scan-time metadata
 * existed still renders correctly.
 */
const resolveInstant = (source: ScanTimestampSource) =>
  source.createdAtISO ?? source.createdAtMs ?? source.createdAt ?? null;

/**
 * Format an instant in an explicit IANA timezone.
 * Returns null if the zone is missing or the runtime cannot resolve it, so
 * callers can silently fall back to local time rather than crash.
 */
export const formatInTimeZone = (
  timestamp: string | number | Date | Timestamp | null | undefined,
  timeZone: string | null | undefined,
): string | null => {
  if (!timestamp || !timeZone) return null;

  try {
    const date =
      typeof timestamp === 'object' && timestamp !== null && 'seconds' in timestamp
        ? new Date(timestamp.seconds * 1000)
        : new Date(timestamp as string | number | Date);
    if (isNaN(date.getTime())) return null;

    return date.toLocaleString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
      timeZone,
    });
  } catch (error) {
    // RangeError when the runtime does not know the zone (older JS engines
    // ship a reduced ICU database) — treat as "no scanner time available".
    return null;
  }
};

/**
 * Render a scan's capture time.
 *
 * `viewerLocal` is always the primary string — one timezone down the whole
 * contact list, so rows stay comparable and sorting matches what is printed.
 * `scannerLocal` is supplied as secondary context only when the scan happened
 * in a different zone than the viewer is currently in.
 */
export const formatScanTime = (
  source: ScanTimestampSource,
): { viewerLocal: string; scannerLocal: string | null } => {
  const instant = resolveInstant(source);
  const viewerLocal = formatTimestamp(instant);

  const scannerLocal = formatInTimeZone(instant, source.scanTimeZone);
  if (!scannerLocal) return { viewerLocal, scannerLocal: null };

  // Same wall-clock reading means the viewer is effectively in the scanner's
  // zone — showing it twice would be noise.
  return {
    viewerLocal,
    scannerLocal: scannerLocal === viewerLocal ? null : scannerLocal,
  };
};

/**
 * Formats a timestamp to a shorter format (date only)
 * @param timestamp - Can be a string, number, Date, or Timestamp object
 * @returns Formatted date string (date only)
 */
export const formatDateOnly = (timestamp: string | number | Date | Timestamp | null | undefined): string => {
  if (!timestamp) {
    return 'Unknown date';
  }

  let date: Date;

  try {
    // Handle different timestamp formats
    if (typeof timestamp === 'string') {
      date = new Date(timestamp);
    } else if (typeof timestamp === 'number') {
      date = new Date(timestamp > 1000000000000 ? timestamp : timestamp * 1000);
    } else if (timestamp instanceof Date) {
      date = timestamp;
    } else if (typeof timestamp === 'object' && 'seconds' in timestamp) {
      date = new Date(timestamp.seconds * 1000);
    } else {
      date = new Date(timestamp);
    }

    if (isNaN(date.getTime())) {
      return 'Invalid date';
    }

    return date.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });

  } catch (error) {
    console.error('Error formatting date:', error, timestamp);
    return 'Invalid date';
  }
};

/**
 * Gets the relative time (e.g., "2 hours ago", "3 days ago")
 * @param timestamp - Can be a string, number, Date, or Timestamp object
 * @returns Relative time string
 */
export const getRelativeTime = (timestamp: string | number | Date | Timestamp | null | undefined): string => {
  if (!timestamp) {
    return 'Unknown time';
  }

  let date: Date;

  try {
    if (typeof timestamp === 'string') {
      date = new Date(timestamp);
    } else if (typeof timestamp === 'number') {
      date = new Date(timestamp > 1000000000000 ? timestamp : timestamp * 1000);
    } else if (timestamp instanceof Date) {
      date = timestamp;
    } else if (typeof timestamp === 'object' && 'seconds' in timestamp) {
      date = new Date(timestamp.seconds * 1000);
    } else {
      date = new Date(timestamp);
    }

    if (isNaN(date.getTime())) {
      return 'Invalid time';
    }

    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 60) {
      return 'Just now';
    } else if (diffInSeconds < 3600) {
      const minutes = Math.floor(diffInSeconds / 60);
      return `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
    } else if (diffInSeconds < 86400) {
      const hours = Math.floor(diffInSeconds / 3600);
      return `${hours} hour${hours > 1 ? 's' : ''} ago`;
    } else if (diffInSeconds < 2592000) {
      const days = Math.floor(diffInSeconds / 86400);
      return `${days} day${days > 1 ? 's' : ''} ago`;
    } else {
      return formatDateOnly(timestamp);
    }

  } catch (error) {
    console.error('Error getting relative time:', error, timestamp);
    return 'Invalid time';
  }
};
