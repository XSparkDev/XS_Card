/**
 * ContactDetailPanel
 *
 * Draggable bottom-sheet for contact details, using the same DraggablePreviewPanel
 * mechanics as the template preview overlay. Mounts as an absolute-fill overlay
 * with pointerEvents="box-none" so the contact list behind it stays scrollable and
 * tappable — the user can tap another contact while this panel is open.
 *
 * Shows the tapped contact's card at the top, with the next contact's card
 * peeking in beneath it — a visual cue that the panel scrolls between contacts.
 * The list snaps one contact at a time (paging), so scrolling always settles
 * with exactly one contact in the primary focus position.
 *
 * Snap positions:
 *   docked → dockedTop  (panel top sits right below the tapped contact)
 *   full   → 0          (full-screen contact detail view)
 *   hidden → off-screen (panel is dismissed)
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  Linking,
  Alert,
  ActivityIndicator,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../constants/colors';
import GradientAvatar from './GradientAvatar';
import DraggablePreviewPanel, {
  DraggablePreviewPanelRef,
  SnapPosition,
} from './cards/DraggablePreviewPanel';
import { formatScanTime } from '../utils/dateFormatter';
import { saveToDeviceContacts } from '../utils/saveToDeviceContacts';

export interface ContactPanelData {
  id?: string;
  name: string;
  surname: string;
  phone: string;
  email?: string;
  company?: string;
  howWeMet?: string;
  createdAt: string | any;
  /** Absolute capture instant + originating zone; see contactSerializer. */
  createdAtISO?: string | null;
  createdAtMs?: number | null;
  scanTimeZone?: string | null;
  isXsCardUser?: boolean;
  profileImageUrl?: string;
  profileImageUrls?: {
    thumbnail?: string;
    medium?: string;
    large?: string;
    original?: string;
  };
  /** Follow-up campaign status — present on contacts received via QR scan. */
  followUpStatus?: 'active' | 'contacted' | 'not_interested' | 'completed' | 'cancelled';
}

/** Stable key for matching a contact across data sources. */
const getContactKey = (c: { name: string; phone: string }): string =>
  `${c.name}::${c.phone}`;

interface ContactDetailPanelProps {
  /** Full list the panel scrolls through — the tapped contact plus its neighbors. */
  contacts: ContactPanelData[];
  /** Index within `contacts` of the tapped contact (primary focus on open). */
  initialIndex: number;
  visible: boolean;
  dockedTop: number;
  onClose: () => void;
  /** Fired when scrolling settles on a different contact than the one passed in. */
  onIndexChange?: (index: number) => void;
  /**
   * Long-press on any copyable field. Wired to the screen's existing
   * copy-to-clipboard sheet so the interaction is identical to long-pressing a
   * contact in the list — one implementation, not two.
   */
  onLongPressCopy?: (contact: ContactPanelData) => void;
  /**
   * Screen-absolute Y (window coordinates, e.g. from measureInWindow) of the
   * lowest point the panel's expanded/FULL position must stop above — the
   * search bar's bottom edge. Optional: omitted or 0 falls back to true-top
   * expansion, so nothing breaks before the parent's first measurement lands.
   */
  expandedTop?: number;
  /**
   * Set of contact keys (name::phone) for which the user activated a calendar
   * invite this session. When a contact's key is in this set, "Book a Meeting"
   * appears above the profile image in the contact card.
   */
  calendarInviteContactKeys?: Set<string>;
  /** Called when the user taps "Book a Meeting" inside the contact card. */
  onBookMeeting?: (contact: ContactPanelData) => void;
}

// How much of the next contact's card peeks in beneath the focused one — a
// subtle hint that the panel is scrollable, not a second fully-readable card.
const PEEK_HEIGHT = 72;
const MIN_CARD_HEIGHT = 360;
// How much of the panel's TOP (close row + avatar + name) stays visible at
// the new partially-collapsed snap state — tall enough to clearly read as
// "the modal is still open, just tucked down," per the sticky-sheet spec.
const PANEL_PEEK_VISIBLE_HEIGHT = 190;

const formatPhone = (phone: string): string => {
  if (!phone) return '';
  const clean = phone.replace(/[\s\-\(\)]/g, '');
  if (clean.startsWith('+')) return clean;
  if (clean.startsWith('00')) return '+' + clean.substring(2);
  if (clean.startsWith('0')) return '+27' + clean.substring(1);
  return clean;
};

function ContactCard({
  contact,
  onLongPressCopy,
  showBookMeeting,
  onBookMeeting,
}: {
  contact: ContactPanelData;
  onLongPressCopy?: (contact: ContactPanelData) => void;
  /** Whether the "Book a Meeting" button should be visible for this contact. */
  showBookMeeting?: boolean;
  onBookMeeting?: (contact: ContactPanelData) => void;
}) {
  // Shared by every copyable row so the gesture behaves identically wherever
  // it is used, and matches the contact list's 250ms delay.
  const longPress = onLongPressCopy
    ? { onLongPress: () => onLongPressCopy(contact), delayLongPress: 250 }
    : {};
  const [imgError, setImgError] = useState(false);
  const [savingToDevice, setSavingToDevice] = useState(false);
  const scanTime = formatScanTime(contact);

  const imageUrl = contact.isXsCardUser
    ? (contact.profileImageUrls?.medium ??
       contact.profileImageUrls?.thumbnail ??
       contact.profileImageUrl ??
       null)
    : null;

  const showImage = !!imageUrl && !imgError;
  const showGradient = contact.isXsCardUser && !showImage;
  const phoneFormatted = formatPhone(contact.phone);

  return (
    <View style={styles.content}>
      {/* Book a Meeting — visible only when the user activated a calendar invite
          for this specific contact via the Follow-Up Active flow. Sits above
          the avatar per the layout spec. */}
      {showBookMeeting && (
        <TouchableOpacity
          style={styles.bookMeetingBtn}
          activeOpacity={0.7}
          onPress={() => onBookMeeting?.(contact)}
        >
          <MaterialIcons name="event" size={18} color="#ffffff" />
          <Text style={styles.bookMeetingText}>Book a Meeting</Text>
        </TouchableOpacity>
      )}

      {/* Avatar */}
      <View style={styles.avatarWrap}>
        {showImage && (
          <Image
            source={{ uri: imageUrl! }}
            style={styles.avatar}
            onError={() => setImgError(true)}
          />
        )}
        {showGradient && <GradientAvatar size={88} />}
        {!contact.isXsCardUser && (
          <View style={styles.plainAvatar}>
            <MaterialIcons name="person" size={44} color="#C0C0C0" />
          </View>
        )}
      </View>

      {/* Name */}
      <Text style={styles.name}>
        {contact.name} {contact.surname}
      </Text>

      {/* XS Card badge */}
      {contact.isXsCardUser && (
        <View style={styles.badge}>
          <MaterialIcons name="verified" size={14} color={COLORS.primary} />
          <Text style={styles.badgeText}>XS Card User</Text>
        </View>
      )}

      {/* Company */}
      {!!contact.company && (
        <Text style={styles.company}>{contact.company}</Text>
      )}

      <View style={styles.divider} />

      {/* Phone — tappable to call */}
      <TouchableOpacity
        style={styles.infoRow}
        {...longPress}
        onPress={() => {
          const dial = phoneFormatted.replace(/[^0-9+]/g, '');
          if (!dial) return;
          Linking.openURL(`tel:${dial}`).catch(() =>
            Alert.alert('Unable to call', 'No phone app available on this device.')
          );
        }}
      >
        <View style={styles.infoIconWrap}>
          <MaterialIcons name="phone" size={20} color={COLORS.secondary} />
        </View>
        <Text style={styles.infoText} numberOfLines={1}>
          {phoneFormatted}
        </Text>
        <MaterialIcons name="chevron-right" size={18} color={COLORS.gray} />
      </TouchableOpacity>

      {/* Email — tappable to compose */}
      {!!contact.email && (
        <TouchableOpacity
          style={styles.infoRow}
          {...longPress}
          onPress={() =>
            Linking.openURL(`mailto:${contact.email}`).catch(() =>
              Alert.alert('Unable to email', 'No email app available on this device.')
            )
          }
        >
          <View style={styles.infoIconWrap}>
            <MaterialIcons name="email" size={20} color={COLORS.secondary} />
          </View>
          <Text style={styles.infoText} numberOfLines={1}>
            {contact.email}
          </Text>
          <MaterialIcons name="chevron-right" size={18} color={COLORS.gray} />
        </TouchableOpacity>
      )}

      {/* How we met */}
      {!!contact.howWeMet && (
        <TouchableOpacity style={styles.infoRow} {...longPress} activeOpacity={0.7}>
          <View style={styles.infoIconWrap}>
            <MaterialIcons
              name={contact.howWeMet === 'Scanned QR Code' ? 'qr-code-scanner' : 'place'}
              size={20}
              color={COLORS.secondary}
            />
          </View>
          <Text style={styles.infoText} numberOfLines={1}>
            {contact.howWeMet}
          </Text>
        </TouchableOpacity>
      )}

      {/* Date added — always in the viewer's own timezone, so every contact in
          the list reads on one clock. When the scan happened somewhere else,
          that local time is added underneath as context. */}
      <TouchableOpacity style={styles.infoRow} {...longPress} activeOpacity={0.7}>
        <View style={styles.infoIconWrap}>
          <MaterialIcons name="event" size={20} color={COLORS.secondary} />
        </View>
        <View style={styles.dateWrap}>
          <Text style={[styles.infoText, styles.dateText]} numberOfLines={1}>
            {scanTime.viewerLocal}
          </Text>
          {!!scanTime.scannerLocal && (
            <Text style={styles.scannerTimeText} numberOfLines={1}>
              {scanTime.scannerLocal} where they scanned
            </Text>
          )}
        </View>
      </TouchableOpacity>

      {/* Save to Contacts — hands off to the OS's own native "add contact"
          screen, pre-filled with this person's details. Deliberately not
          wired to `longPress`: unlike the rows above, this is an action, not
          a value to copy. */}
      <TouchableOpacity
        style={styles.infoRow}
        activeOpacity={0.7}
        disabled={savingToDevice}
        onPress={async () => {
          setSavingToDevice(true);
          const result = await saveToDeviceContacts(contact);
          setSavingToDevice(false);
          if (result.status === 'error') {
            Alert.alert('Unable to open Contacts', result.message);
          }
          // On success we show nothing here — the native "add contact" screen
          // is now on top and gives its own save confirmation.
        }}
      >
        <View style={styles.infoIconWrap}>
          {savingToDevice ? (
            <ActivityIndicator size="small" color={COLORS.secondary} />
          ) : (
            <MaterialIcons name="contact-page" size={20} color={COLORS.secondary} />
          )}
        </View>
        <Text style={styles.infoText} numberOfLines={1}>
          Save to Contacts
        </Text>
        <MaterialIcons name="chevron-right" size={18} color={COLORS.gray} />
      </TouchableOpacity>
    </View>
  );
}

export default function ContactDetailPanel({
  contacts,
  initialIndex,
  visible,
  dockedTop,
  onClose,
  onIndexChange,
  onLongPressCopy,
  expandedTop,
  calendarInviteContactKeys,
  onBookMeeting,
}: ContactDetailPanelProps) {
  const insets = useSafeAreaInsets();
  const [containerH, setContainerH] = useState(0);
  const [listAreaH, setListAreaH] = useState(0);
  const [snapPos, setSnapPos] = useState<SnapPosition>('hidden');
  const panelRef = useRef<DraggablePreviewPanelRef>(null);
  const listRef = useRef<FlatList<ContactPanelData>>(null);
  const overlayRef = useRef<View>(null);
  const opened = useRef(false);
  const prevIndex = useRef<number | null>(null);
  // The overlay's own screen-absolute top, so the parent-supplied expandedTop
  // (also screen-absolute) can be converted into this panel's local
  // coordinate space. 0 until measured, which safely falls back to the
  // original true-top FULL behaviour for the first render or two.
  const [overlayTopInWindow, setOverlayTopInWindow] = useState(0);

  const safeIndex = Math.max(0, Math.min(initialIndex, Math.max(0, contacts.length - 1)));

  // Each row is the visible-list-area height minus a small peek of the next
  // contact — a subtle cue that there's more to scroll to. Recomputes whenever
  // the panel's own layout changes, so it stays correct across screen sizes
  // and between the docked / expanded snap states.
  const cardHeight = Math.max(MIN_CARD_HEIGHT, listAreaH - PEEK_HEIGHT);

  // Open panel once layout is measured
  useEffect(() => {
    if (visible && containerH > 0 && !opened.current) {
      opened.current = true;
      panelRef.current?.snapTo('docked');
    }
  }, [visible, containerH]);

  // Measure the overlay's own screen-absolute top once it's laid out, so
  // expandedTop (screen-absolute, from the parent) can be translated into
  // this panel's local translateY space.
  useEffect(() => {
    if (visible && containerH > 0) {
      overlayRef.current?.measureInWindow((_x, y) => setOverlayTopInWindow(y));
    }
  }, [visible, containerH]);

  // Local, panel-relative version of expandedTop. Falls back to 0 (true top —
  // the original FULL behaviour) until both measurements have landed.
  const localExpandedTop = expandedTop
    ? Math.max(0, expandedTop - overlayTopInWindow)
    : 0;

  // When a different contact is tapped (either fresh open, or tapped again
  // while the panel is already showing another one): scroll the list so that
  // contact becomes the primary focus, and reopen if it had been dismissed.
  useEffect(() => {
    if (prevIndex.current !== null && prevIndex.current !== safeIndex && cardHeight > 0) {
      listRef.current?.scrollToOffset({ offset: safeIndex * cardHeight, animated: opened.current });
      if (opened.current && panelRef.current?.getSnap() === 'hidden') {
        panelRef.current.snapTo('docked');
      }
    }
    prevIndex.current = safeIndex;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeIndex, cardHeight]);

  // Close from parent
  useEffect(() => {
    if (!visible) {
      opened.current = false;
      panelRef.current?.snapTo('hidden');
    }
  }, [visible]);

  const handleSnapChange = (pos: SnapPosition) => {
    setSnapPos(pos);
    if (pos === 'hidden') onClose();
  };

  const handleMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (cardHeight <= 0) return;
    const idx = Math.max(
      0,
      Math.min(Math.round(e.nativeEvent.contentOffset.y / cardHeight), contacts.length - 1)
    );
    if (idx !== prevIndex.current) {
      prevIndex.current = idx;
      onIndexChange?.(idx);
    }
  };

  if (!contacts.length) return null;

  return (
    <View
      ref={overlayRef}
      style={styles.overlay}
      pointerEvents="box-none"
      onLayout={(e) => setContainerH(e.nativeEvent.layout.height)}
    >
      {containerH > 0 && (
        <DraggablePreviewPanel
          ref={panelRef}
          dockedTop={dockedTop}
          availableHeight={containerH}
          onSnapChange={handleSnapChange}
          expandedTop={localExpandedTop}
          peekHeight={PANEL_PEEK_VISIBLE_HEIGHT}
        >
          {/* Close button row — sits just below the drag handle. When the panel is
              expanded to full screen its top reaches under the notch/status bar, so
              drop the close button down past the safe-area inset to keep it tappable. */}
          <View
            style={[
              styles.closeRow,
              snapPos === 'full' && { paddingTop: Math.max(insets.top - 24, 8) },
            ]}
          >
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeButton}
              hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
            >
              <MaterialIcons name="close" size={24} color={COLORS.gray} />
            </TouchableOpacity>
          </View>

          <View
            style={styles.listArea}
            onLayout={(e) => setListAreaH(e.nativeEvent.layout.height)}
          >
            {listAreaH > 0 && (
              <FlatList
                ref={listRef}
                data={contacts}
                extraData={calendarInviteContactKeys}
                keyExtractor={(item, index) => `${item.phone}-${item.name}-${index}`}
                renderItem={({ item }) => (
                  <View style={{ height: cardHeight, overflow: 'hidden' }}>
                    <ContactCard
                      contact={item}
                      onLongPressCopy={onLongPressCopy}
                      showBookMeeting={
                        !!calendarInviteContactKeys &&
                        calendarInviteContactKeys.has(getContactKey(item))
                      }
                      onBookMeeting={onBookMeeting}
                    />
                  </View>
                )}
                showsVerticalScrollIndicator={false}
                snapToInterval={cardHeight}
                decelerationRate="fast"
                disableIntervalMomentum
                getItemLayout={(_, index) => ({
                  length: cardHeight,
                  offset: cardHeight * index,
                  index,
                })}
                initialScrollIndex={safeIndex}
                onMomentumScrollEnd={handleMomentumScrollEnd}
              />
            )}
          </View>
        </DraggablePreviewPanel>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 20,
    elevation: 20,
  },
  closeRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  closeButton: {
    padding: 4,
  },
  listArea: {
    flex: 1,
  },
  content: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingBottom: 40,
  },
  bookMeetingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 22,
    marginBottom: 16,
    // Subtle elevation so the CTA reads as lifted above the detail rows.
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  bookMeetingText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
    fontFamily: 'Montserrat_600SemiBold',
    letterSpacing: 0.3,
  },
  avatarWrap: {
    marginBottom: 14,
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
  },
  plainAvatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#F0F0F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: {
    fontSize: 22,
    fontWeight: '700',
    fontFamily: 'Montserrat_700Bold',
    color: COLORS.black,
    textAlign: 'center',
    marginBottom: 6,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  badgeText: {
    fontSize: 13,
    color: COLORS.primary,
    fontFamily: 'Montserrat_500Medium',
  },
  company: {
    fontSize: 14,
    color: COLORS.gray,
    fontFamily: 'Montserrat_500Medium',
    marginBottom: 4,
    textAlign: 'center',
  },
  divider: {
    width: '100%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E5E5EA',
    marginVertical: 16,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F0F0F0',
  },
  infoIconWrap: {
    width: 32,
    alignItems: 'center',
    marginRight: 12,
  },
  infoText: {
    flex: 1,
    fontSize: 16,
    color: COLORS.black,
    fontFamily: 'Montserrat_500Medium',
  },
  dateText: {
    color: COLORS.gray,
    fontSize: 14,
  },
  // Lets the row hold two stacked lines without disturbing the icon's
  // vertical centring or the single-line rows above it.
  dateWrap: {
    flex: 1,
    minWidth: 0,
  },
  // Secondary line — quieter than the primary time so the viewer's own clock
  // stays the thing being read first.
  scannerTimeText: {
    color: COLORS.gray,
    fontSize: 11.5,
    marginTop: 1,
    opacity: 0.8,
  },
});
