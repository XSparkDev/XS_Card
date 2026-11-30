/**
 * Save a saved XS Card contact into the phone's own native Contacts app.
 *
 * This intentionally does NOT go through expo-contacts' read/write contact
 * store APIs (addContactAsync, requestPermissionsAsync) — it uses
 * `presentFormAsync` with no `contactId`, which hands off to the OS's own
 * "New Contact" screen (CNContactViewController on iOS, the
 * ContactsContract.Intents.Insert activity on Android) pre-filled with the
 * data below. Per Apple's and Android's own docs this creation flow needs no
 * Contacts permission on either platform — the user is looking at system UI
 * they explicitly chose to open, not granting the app standing access to
 * their address book. That keeps this feature genuinely native and removes
 * an entire class of permission-denied handling this task would otherwise need.
 *
 * We deliberately never show our own "Contact saved!" toast: presentFormAsync
 * resolves once the native screen is dismissed but does not reliably report
 * save vs. cancel across iOS and Android, and the native screen already gives
 * the user its own save confirmation. Manufacturing a success message we
 * can't actually verify would risk lying to the user, which is worse than
 * saying nothing.
 */
import * as Contacts from 'expo-contacts';
import * as FileSystem from 'expo-file-system';

export interface DeviceContactSource {
  name: string;
  surname: string;
  phone: string;
  email?: string;
  company?: string;
  isXsCardUser?: boolean;
  profileImageUrl?: string;
  profileImageUrls?: {
    thumbnail?: string;
    medium?: string;
    large?: string;
    original?: string;
  };
}

export type SaveToDeviceOutcome =
  | { status: 'presented' } // Native form was shown; its own UI now owns the outcome.
  | { status: 'error'; message: string };

// Same normalisation ContactDetailPanel already uses for the tappable phone
// row, reused here so the number that lands in the native form matches what
// the user sees on screen.
const formatPhone = (phone: string): string => {
  if (!phone) return '';
  const clean = phone.replace(/[\s\-\(\)]/g, '');
  if (clean.startsWith('+')) return clean;
  if (clean.startsWith('00')) return '+' + clean.substring(2);
  if (clean.startsWith('0')) return '+27' + clean.substring(1);
  return clean;
};

/**
 * Best-effort local copy of the contact's profile photo. expo-contacts needs a
 * local file URI for the `image` field — a remote Firebase Storage URL can't
 * be used directly. Failure here (slow network, no image, download error) is
 * never fatal: the caller just omits the photo and proceeds with everything
 * else, since a name/phone contact without a picture is still a fully useful
 * outcome and one bad avatar fetch shouldn't block the whole feature.
 */
async function downloadProfileImage(uri: string): Promise<string | null> {
  try {
    const target = `${FileSystem.cacheDirectory}xscard-contact-${Date.now()}.jpg`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const result = await FileSystem.downloadAsync(uri, target);
    clearTimeout(timeout);
    return result.uri;
  } catch {
    return null;
  }
}

/**
 * Present the OS's native "add contact" form pre-filled with `contact`.
 * Resolves once presented (or on a genuine failure) — it does not wait for
 * the user to finish with the native screen's own save/cancel.
 */
export async function saveToDeviceContacts(
  contact: DeviceContactSource,
): Promise<SaveToDeviceOutcome> {
  const fullName = [contact.name, contact.surname].filter(Boolean).join(' ').trim();

  // Resolve the best available profile image the same way the detail panel's
  // avatar does — largest first, falling back down to the legacy single URL.
  const remoteImageUrl = contact.isXsCardUser
    ? contact.profileImageUrls?.medium ??
      contact.profileImageUrls?.thumbnail ??
      contact.profileImageUrl ??
      null
    : null;

  const localImageUri = remoteImageUrl ? await downloadProfileImage(remoteImageUrl) : null;

  const phone = formatPhone(contact.phone);

  const newContact: Contacts.Contact = {
    contactType: Contacts.ContactTypes.Person,
    name: fullName || contact.name || contact.surname || '',
    firstName: contact.name || undefined,
    lastName: contact.surname || undefined,
    company: contact.company || undefined,
    // Only include arrays when there's something to put in them — an empty
    // `phoneNumbers: []` still adds a blank, awkward row to the native form.
    ...(phone
      ? { phoneNumbers: [{ number: phone, label: 'mobile', isPrimary: true }] }
      : {}),
    ...(contact.email
      ? { emails: [{ email: contact.email, label: 'work', isPrimary: true }] }
      : {}),
    ...(localImageUri ? { image: { uri: localImageUri } } : {}),
  };

  try {
    // No contactId → this is the permission-less "create new" form, not an
    // edit of an existing system contact.
    await Contacts.presentFormAsync(undefined, newContact);
    return { status: 'presented' };
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Could not open Contacts',
    };
  }
}
