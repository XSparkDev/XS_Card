/**
 * PreviewFocusContext
 *
 * The channel an editable element inside the live card preview uses to say
 * "I am the field being edited, and here is the node to measure".
 *
 * It exists so keyboard avoidance can live in ONE place (the preview's scroll
 * container) without threading callbacks through every template. Any editable
 * component — the five card templates today, anything added later — only has to
 * call `onFocusField` / `onBlurField`; it needs to know nothing about keyboards,
 * scrolling or measurement.
 *
 * The default value is a pair of no-ops, so editable components still work
 * unchanged outside a provider (e.g. the read-only CardPreviewModal).
 */
import React, { createContext, useContext } from 'react';

/** Anything measurable in window coordinates — a TextInput or View ref. */
export interface MeasurableNode {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

export interface PreviewFocusContextValue {
  /** An editable element gained focus. */
  onFocusField: (node: MeasurableNode | null) => void;
  /**
   * An editable element lost focus. Pass the same node that was focused so a
   * late blur from the previous field cannot clear the newly focused one.
   */
  onBlurField: (node?: MeasurableNode | null) => void;
}

const noop = () => {};

const PreviewFocusContext = createContext<PreviewFocusContextValue>({
  onFocusField: noop,
  onBlurField: noop,
});

export const PreviewFocusProvider = PreviewFocusContext.Provider;

export function usePreviewFocus(): PreviewFocusContextValue {
  return useContext(PreviewFocusContext);
}

export default PreviewFocusContext;
