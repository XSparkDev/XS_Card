/**
 * useKeyboardFrame
 *
 * Reports the live geometry of the on-screen keyboard, so callers can decide
 * whether something is obscured by measuring against it instead of guessing
 * with a hardcoded offset.
 *
 * `screenY` — the keyboard's TOP edge — is the useful number: comparing a
 * measured view rect against it answers "is this covered?" directly, and it
 * stays correct across keyboard heights, OEM keyboards, accessory bars and
 * emoji/hardware keyboard switches without any per-device constants.
 *
 * Platform note: iOS emits `keyboardWill*` before the animation starts, which
 * is what lets a follow-up movement stay in step with the system animation.
 * Android has no `will*` equivalent, so it uses `keyboardDid*` and the
 * adjustment necessarily lands just after the keyboard has settled.
 */
import { useEffect, useState } from 'react';
import { Dimensions, EmitterSubscription, Keyboard, KeyboardEvent, Platform } from 'react-native';

export interface KeyboardFrame {
  /** True while the keyboard is on screen (or animating onto it, on iOS). */
  isVisible: boolean;
  /** Top edge of the keyboard in screen coordinates. Screen height when hidden. */
  screenY: number;
  /** Keyboard height in px. 0 when hidden. */
  height: number;
  /** OS-reported animation duration in ms. 0 on Android, which does not report one. */
  duration: number;
}

const hiddenFrame = (): KeyboardFrame => ({
  isVisible: false,
  screenY: Dimensions.get('screen').height,
  height: 0,
  duration: 0,
});

export function useKeyboardFrame(): KeyboardFrame {
  const [frame, setFrame] = useState<KeyboardFrame>(hiddenFrame);

  useEffect(() => {
    const onShowOrChange = (e: KeyboardEvent) => {
      const screenH = Dimensions.get('screen').height;
      const { screenY, height } = e.endCoordinates;

      // `willChangeFrame` also fires as the keyboard leaves, with a frame parked
      // at (or below) the bottom of the screen — treat that as hidden.
      if (height <= 0 || screenY >= screenH) {
        setFrame(hiddenFrame());
        return;
      }

      setFrame({
        isVisible: true,
        screenY,
        height,
        duration: e.duration ?? 0,
      });
    };

    const onHide = () => setFrame(hiddenFrame());

    const subs: EmitterSubscription[] =
      Platform.OS === 'ios'
        ? [
            // Covers appearance, dismissal and every mid-session height change
            // (emoji keyboard, predictive bar, hardware keyboard toolbar).
            Keyboard.addListener('keyboardWillChangeFrame', onShowOrChange),
            Keyboard.addListener('keyboardWillHide', onHide),
          ]
        : [
            Keyboard.addListener('keyboardDidShow', onShowOrChange),
            Keyboard.addListener('keyboardDidHide', onHide),
          ];

    return () => subs.forEach((s) => s.remove());
  }, []);

  return frame;
}

export default useKeyboardFrame;
