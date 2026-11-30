/**
 * Contact serialization for API responses.
 *
 * One definition of how a stored contact becomes JSON, so every read path
 * returns the same shape. Previously each endpoint did its own thing: one
 * emitted `createdAtMs`, another emitted only a display string, and
 * getAllContacts emitted raw Firestore timestamps the clients could not parse.
 *
 * Timestamp contract (mirrors the `eventDate` / `eventDateISO` pairing already
 * used by eventController):
 *   createdAt    — legacy human string, UTC. Kept byte-identical for existing
 *                  consumers (vCard export, client-side dedupe keys).
 *   createdAtISO — the absolute instant, ISO 8601. THIS is what clients should
 *                  render from, localising it themselves.
 *   createdAtMs  — the same instant as epoch ms, for sorting/filtering without
 *                  re-parsing.
 *
 * The stored instant is timezone-agnostic by design; `scanTimeZone` carries the
 * zone the scan physically happened in, so a viewer can show both their own
 * local time and the scanner's.
 */

const { formatDate, convertToISOString } = require('./dateFormatter');

/**
 * Coerce any of the shapes `createdAt` arrives in — Firestore Timestamp
 * (`.toDate()`), a JSON-serialized Timestamp (`_seconds` / `seconds`), an ISO
 * string, or a Date — into a Date. Returns null when nothing usable is present.
 */
const toDate = (value) => {
  if (!value) return null;

  // Firestore Timestamp instance (server-side reads).
  if (typeof value.toDate === 'function') {
    const date = value.toDate();
    return isNaN(date) ? null : date;
  }

  // Timestamp that has been through JSON: `_seconds` from the Admin SDK,
  // `seconds` from the client SDK.
  const seconds = value._seconds ?? value.seconds;
  if (typeof seconds === 'number') return new Date(seconds * 1000);

  if (value instanceof Date) return isNaN(value) ? null : value;

  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return isNaN(date) ? null : date;
  }

  return null;
};

/**
 * Normalise a persisted IANA zone. Anything unrecognised is dropped rather
 * than passed through, so a client is never handed a zone it cannot resolve
 * (a bad value would otherwise throw inside Intl.DateTimeFormat).
 */
const normalizeTimeZone = (timeZone) => {
  if (!timeZone || typeof timeZone !== 'string') return null;
  try {
    // Throws RangeError on an unknown identifier.
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return timeZone;
  } catch (error) {
    return null;
  }
};

/** Serialize one stored contact for an API response. */
const serializeContact = (contact) => {
  if (!contact || typeof contact !== 'object') return contact;

  const date = toDate(contact.createdAt);

  return {
    ...contact,
    // Formatted from the normalised Date, not the raw field: formatDate only
    // understands `_seconds`/string/Date, so a Timestamp exposing just
    // `.toDate()` would otherwise serialize as null.
    createdAt: date ? formatDate(date) : null,
    createdAtISO: date ? convertToISOString(date) : null,
    createdAtMs: date ? date.getTime() : null,
    // Always present (null when unknown) so clients can branch on it without
    // an existence check. Historical contacts predate capture and stay null.
    scanTimeZone: normalizeTimeZone(contact.scanTimeZone),
    scanUtcOffsetMinutes:
      typeof contact.scanUtcOffsetMinutes === 'number' ? contact.scanUtcOffsetMinutes : null,
  };
};

/** Serialize a contactList array, newest first. */
const serializeContactList = (contactList) => {
  if (!Array.isArray(contactList)) return [];
  return contactList
    .map(serializeContact)
    .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
};

module.exports = { serializeContact, serializeContactList, toDate, normalizeTimeZone };
