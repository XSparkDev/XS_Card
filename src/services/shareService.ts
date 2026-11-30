/**
 * Share Service — the single entry point for all sharing in the app.
 *
 * Presents the OS share sheet directly: UIActivityViewController on iOS and the
 * ACTION_SEND chooser on Android, both via React Native's built-in `Share` API.
 * There is no intermediary popup, no branded share screen, and no custom UI —
 * tapping Share goes straight to the platform sheet.
 *
 * This replaces four separate custom "Share via" modals (Cards, Contacts,
 * Calendar, Calendar Preferences) that each rebuilt the same payloads inline.
 * The payloads below are byte-identical to the ones those modals produced from
 * their "More" option, so what recipients receive is unchanged — only the
 * picker in front of it is gone.
 */

import { Share } from 'react-native';

/** Outcome of a share attempt, so callers can keep their existing handlers. */
export type ShareOutcome = 'shared' | 'dismissed' | 'failed';

export interface ShareResult {
  outcome: ShareOutcome;
  /** Target the user picked, when iOS reports one. Null on Android. */
  activityType?: string | null;
  /** The untouched `Share.share` return, for callers that report it onward. */
  raw?: Awaited<ReturnType<typeof Share.share>>;
  error?: unknown;
}

export interface SharePayload {
  /** Body text, without the link. */
  message: string;
  /** Canonical link, when the entity has one. */
  url?: string;
  /** Sheet subject / title. */
  title?: string;
}

/**
 * Present the native share sheet.
 *
 * The link is both appended to the message and passed as `url`: Android's
 * ACTION_SEND has no separate url slot and drops it otherwise, while iOS uses
 * it to build a rich preview. This mirrors exactly what the old modals sent.
 *
 * Never throws — a cancelled or failed share is reported through the result so
 * callers can keep their existing success/cancel/error handling.
 */
export const presentShareSheet = async (payload: SharePayload): Promise<ShareResult> => {
  const { message, url, title } = payload;

  try {
    const result = await Share.share({
      message: url ? `${message}\n\n${url}` : message,
      url: url || undefined,
      ...(title ? { title } : {}),
    });

    if (result.action === Share.sharedAction) {
      return { outcome: 'shared', activityType: result.activityType ?? null, raw: result };
    }
    return { outcome: 'dismissed', raw: result };
  } catch (error) {
    return { outcome: 'failed', error };
  }
};

// ---------------------------------------------------------------------------
// Payload builders — one definition per shareable entity.
// ---------------------------------------------------------------------------

/** Minimum a contact needs to be shareable. Matches the app's Contact shape. */
export interface ShareableContact {
  name?: string;
  surname?: string;
  phone?: string;
  email?: string;
  company?: string;
  howWeMet?: string;
}

/**
 * A saved contact's details as plain text. There is no link — a saved contact
 * is not a public page, so only the fields the user already holds are shared.
 *
 * `formatPhone` is injected because phone formatting is a screen-level concern
 * (country-code handling lives with the contacts UI).
 */
export const buildContactShare = (
  contact: ShareableContact,
  formatPhone: (phone: string) => string = (phone) => phone,
): SharePayload => ({
  message:
    `Contact Information:\n` +
    `Name: ${contact.name} ${contact.surname}\n` +
    `Phone: ${formatPhone(contact.phone ?? '')}` +
    `${contact.email ? `\nEmail: ${contact.email}` : ''}` +
    `${contact.company ? `\nCompany: ${contact.company}` : ''}` +
    `\nMet at: ${contact.howWeMet}`,
  title: `Contact: ${contact.name} ${contact.surname}`,
});

/** The user's own digital business card — a public link others can open. */
export const buildCardShare = (apiBaseUrl: string, userId: string): SharePayload => ({
  message: 'Check out my digital business card!',
  url: `${apiBaseUrl}/saveContact.html?userId=${userId}`,
  title: 'My Digital Business Card',
});

/** The user's public availability page, for booking a meeting. */
export const buildCalendarShare = (bookingUrl: string): SharePayload => ({
  message: 'Schedule a meeting with me!',
  url: bookingUrl,
  title: 'My Calendar Booking Link',
});
