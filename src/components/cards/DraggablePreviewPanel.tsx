/**
 * DraggablePreviewPanel
 *
 * A sticky snap-based bottom-sheet with up to four defined resting states.
 * Built on react-native-gesture-handler (PanGestureHandler) + the core
 * Animated API — gesture tracking driven from JS for reliable clamping,
 * snap animations native-driven for smooth 60fps transitions.
 *
 * The panel follows the user's finger during a drag but ALWAYS settles at
 * one of the predefined snap positions on release — never at an arbitrary
 * point.  The snap spring is critically damped with overshoot clamping so
 * the panel locks into place with no wobble.
 *
 * Snap positions (translateY within the container):
 *   full   → expandedTop or 0  (maximum upward — search stays visible)
 *   docked → dockedTop         (default — selected contact stays visible)
 *   peek   → availableH - peekHeight (partially collapsed, still visibly open)
 *   hidden → availableH        (fully dismissed / off-screen)
 *
 * State transitions are sequential:
 *   full ↔ docked ↔ peek → hidden
 * No state-skipping: docked can only reach full (up) or peek (down), never
 * jump directly to hidden.  Peek can only reach docked (up) or hidden (down).
 *
 * When peekHeight is omitted the original 3-state (full/docked/hidden)
 * behaviour is preserved — existing consumers are unaffected.
 */
import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import {
  PanGestureHandler,
  PanGestureHandlerGestureEvent,
  PanGestureHandlerStateChangeEvent,
  State,
} from 'react-native-gesture-handler';
import { COLORS } from '../../constants/colors';

export type SnapPosition = 'hidden' | 'docked' | 'full' | 'peek';

export interface DraggablePreviewPanelRef {
  snapTo: (pos: SnapPosition) => void;
  getSnap: () => SnapPosition;
}

interface DraggablePreviewPanelProps {
  /** translateY for the DOCKED position = height of the template selector above the panel. */
  dockedTop: number;
  /** Total draggable area height (below the nav header). HIDDEN equals this. */
  availableHeight: number;
  /** Preview content (the rendered card). */
  children: React.ReactNode;
  /** Fired whenever the resting snap position changes. */
  onSnapChange?: (pos: SnapPosition) => void;
  /**
   * translateY for the FULL/expanded position. Optional — defaults to 0 (true
   * top), which is the original behaviour every existing consumer relies on.
   * Pass a positive offset when something above the panel (e.g. a search bar)
   * must stay visible even at maximum expansion.
   */
  expandedTop?: number;
  /**
   * Enables a 4th snap state, PEEK, sitting between DOCKED and HIDDEN — the
   * panel slides down until only this many px of its top remain on screen.
   * Omit to keep the original 3-state (docked/full/hidden) behaviour exactly
   * as before; every existing consumer omits this and is unaffected.
   */
  peekHeight?: number;
}

// Critically-damped spring with overshoot clamping — reaches the target as
// fast as possible, stops exactly there with NO wobble or bounce.  This is
// what makes the snap feel like a physical lock rather than a springy bounce.
const SPRING = {
  stiffness: 350,
  damping: 35,
  mass: 1,
  overshootClamping: true,
  useNativeDriver: true,
} as const;

// ── Gesture resolution thresholds ──────────────────────────────────────────
// FLICK_VELOCITY: pts/sec above which a gesture is a deliberate flick —
// velocity alone determines both direction and transition.
const FLICK_VELOCITY = 700;
// TRANSITION_FRACTION: for slow drags, the finger must travel at least this
// fraction of the gap between the current and the next snap point before the
// panel commits to transitioning.  Below it the panel snaps back.
const TRANSITION_FRACTION = 0.35;

const DraggablePreviewPanel = forwardRef<DraggablePreviewPanelRef, DraggablePreviewPanelProps>(
  ({ dockedTop, availableHeight, children, onSnapChange, expandedTop, peekHeight }, ref) => {
    // ── Snap position values (translateY) ──────────────────────────────────
    // FULL defaults to 0 (true top) exactly as before; only moves down when a
    // consumer opts in via expandedTop.  DOCKED is clamped never to sit above
    // FULL, which only matters once FULL > 0.
    const FULL = Math.max(0, expandedTop ?? 0);
    const DOCKED = Math.max(FULL, dockedTop);
    const HIDDEN = Math.max(DOCKED + 1, availableHeight);
    // PEEK only exists when opted-in via peekHeight; otherwise the 4th state
    // is simply never reachable — preserving the exact original 3-state
    // behaviour for every consumer that omits it.
    const PEEK = peekHeight != null
      ? Math.max(DOCKED, Math.min(HIDDEN, availableHeight - peekHeight))
      : null;

    const translateY = useRef(new Animated.Value(HIDDEN)).current;
    // Live value of translateY — kept in sync via listener so we can read the
    // current visual position when a new gesture starts (even mid-spring).
    const latest = useRef(HIDDEN);
    const currentSnap = useRef<SnapPosition>('hidden');
    // The Y position at the moment the user's finger first touched down.
    // All gesture displacement is computed relative to this anchor.
    const gestureBaseY = useRef(0);

    const valueFor = (pos: SnapPosition) =>
      pos === 'full' ? FULL
      : pos === 'docked' ? DOCKED
      : pos === 'peek' ? (PEEK ?? HIDDEN)
      : HIDDEN;

    const animateTo = (pos: SnapPosition) => {
      currentSnap.current = pos;
      Animated.spring(translateY, { toValue: valueFor(pos), ...SPRING }).start();
      onSnapChange?.(pos);
    };

    useImperativeHandle(ref, () => ({
      snapTo: animateTo,
      getSnap: () => currentSnap.current,
    }));

    // Keep `latest` in sync with the animated value so we can pick up the
    // current visual position when a new gesture starts.
    useEffect(() => {
      const id = translateY.addListener(({ value }) => {
        latest.current = value;
      });
      return () => translateY.removeListener(id);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Re-snap if layout sizes change while open.
    useEffect(() => {
      if (currentSnap.current !== 'hidden') {
        translateY.setValue(valueFor(currentSnap.current));
        latest.current = valueFor(currentSnap.current);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [FULL, DOCKED, PEEK, HIDDEN]);

    // ── Gesture handling (JS-driven for reliable clamping) ─────────────────
    //
    // Previous implementation used Animated.event + setOffset/flattenOffset
    // with useNativeDriver.  That pattern has a threading race: the native
    // event loop writes translationY values before the JS-dispatched
    // setOffset lands, causing the panel to track from the wrong base and
    // end up at arbitrary positions.
    //
    // This version tracks the gesture entirely in JS:
    //   • On BEGAN: record gestureBaseY = current visual position
    //   • On each event: setValue(clamp(gestureBaseY + translationY))
    //   • On END: resolve snap state, spring to that exact position
    //
    // The JS→native bridge cost of setValue is negligible for a drag handle.

    const onGestureEvent = (e: PanGestureHandlerGestureEvent) => {
      const { translationY: ty } = e.nativeEvent;
      const rawY = gestureBaseY.current + ty;
      // Hard-clamp during drag — the panel can NEVER go above FULL or below
      // HIDDEN, not even visually.
      translateY.setValue(Math.max(FULL, Math.min(HIDDEN, rawY)));
    };

    /**
     * Next valid state given current state + direction.  Sequential only:
     * full ↔ docked ↔ peek → hidden.  No state-skipping.
     */
    const getNextState = (
      current: SnapPosition,
      direction: 'up' | 'down',
    ): SnapPosition | null => {
      if (direction === 'up') {
        switch (current) {
          case 'docked': return 'full';
          case 'peek':   return 'docked';
          default:       return null; // full or hidden — nowhere to go
        }
      } else {
        switch (current) {
          case 'full':   return 'docked';
          case 'docked': return PEEK != null ? 'peek' : 'hidden';
          case 'peek':   return 'hidden';
          default:       return null; // hidden — already dismissed
        }
      }
    };

    const onHandlerStateChange = (e: PanGestureHandlerStateChangeEvent) => {
      const {
        state,
        oldState,
        translationY: gestureTranslationY,
        velocityY,
      } = e.nativeEvent;

      // ── Gesture start: anchor to current visual position ─────────────
      if (
        state === State.BEGAN ||
        (state === State.ACTIVE && oldState === State.BEGAN)
      ) {
        gestureBaseY.current = latest.current;
        return;
      }

      // ── Gesture end: resolve to a defined snap point ─────────────────
      if (oldState === State.ACTIVE) {
        const from = currentSnap.current;
        const absVelocity = Math.abs(velocityY);
        const isFlick = absVelocity > FLICK_VELOCITY;

        // A strong flick's velocity overrides net displacement direction —
        // handles mid-gesture reversals naturally.
        const direction: 'up' | 'down' = isFlick
          ? (velocityY < 0 ? 'up' : 'down')
          : (gestureTranslationY < 0 ? 'up' : 'down');

        const nextState = getNextState(from, direction);

        if (!nextState) {
          // No valid transition in this direction — lock back.
          animateTo(from);
          return;
        }

        // For slow drags: only commit to a transition if the finger
        // traveled at least TRANSITION_FRACTION of the gap to the next
        // snap point.  Otherwise snap back to the current state.
        const fromY = valueFor(from);
        const nextY = valueFor(nextState);
        const gap = Math.abs(nextY - fromY);
        const absDistance = Math.abs(gestureTranslationY);

        if (isFlick || absDistance > gap * TRANSITION_FRACTION) {
          animateTo(nextState);
        } else {
          animateTo(from);
        }
      }
    };

    return (
      <View style={styles.root} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.panel,
            { height: availableHeight, transform: [{ translateY }] },
          ]}
        >
          {/* Drag handle — the entire grabber bar is the drag target. */}
          <PanGestureHandler
            onGestureEvent={onGestureEvent}
            onHandlerStateChange={onHandlerStateChange}
            activeOffsetY={[-8, 8]}
          >
            <Animated.View style={styles.grabber}>
              <View style={styles.handle} />
            </Animated.View>
          </PanGestureHandler>

          <View style={styles.content}>{children}</View>
        </Animated.View>
      </View>
    );
  },
);

DraggablePreviewPanel.displayName = 'DraggablePreviewPanel';

export default DraggablePreviewPanel;

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
  },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 12,
  },
  grabber: {
    paddingTop: 10,
    paddingBottom: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#C7CCD6',
  },
  content: {
    flex: 1,
    overflow: 'hidden',
  },
});
