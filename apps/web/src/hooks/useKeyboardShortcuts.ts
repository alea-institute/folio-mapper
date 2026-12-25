import { useCallback, useEffect, useRef, useState } from 'react';
import { useMappingStore } from '../store/mapping-store';

const NON_TEXT_INPUTS = ['checkbox', 'radio', 'button', 'submit', 'reset'];

const CONTROLS = 'button, a[href], summary, [role="button"], [role="tab"]';

/**
 * True when the focused element needs this key itself. `clicked` is the control
 * that got its focus from a mouse click, if any.
 */
function belongsToFocusedElement(e: KeyboardEvent, clicked: Element | null): boolean {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.matches('textarea, select')) return true;
  if (target instanceof HTMLInputElement && !NON_TEXT_INPUTS.includes(target.type)) return true;
  // Enter activates a control that the user reached with the keyboard. After a
  // mouse click, Enter still moves on to the next item.
  return e.key === 'Enter' && target.matches(CONTROLS) && target !== clicked;
}

/**
 * Keyboard shortcuts for the mapping screen.
 * Enter/ArrowRight=Next, ArrowLeft=Prev, S=Skip, Shift+A=Accept All,
 * G=GoTo, ?=Shortcuts, Ctrl+E=Export, Esc=Close
 */
export function useKeyboardShortcuts(active: boolean, onExport?: () => void, onSuggest?: () => void, onReview?: () => void) {
  const { nextItem, prevItem, skipItem, acceptAllDefaults, goToItem, totalItems } =
    useMappingStore();
  const [showGoToDialog, setShowGoToDialog] = useState(false);
  const [showShortcutsOverlay, setShowShortcutsOverlay] = useState(false);

  // `:focus-visible` cannot tell a click from Tab here: browsers turn it on when
  // the key goes down, before this handler runs.
  const clickedControl = useRef<Element | null>(null);
  useEffect(() => {
    const onPointerDown = (e: Event) => {
      clickedControl.current = e.target instanceof Element ? e.target.closest(CONTROLS) : null;
    };
    const onFocusIn = (e: Event) => {
      if (e.target !== clickedControl.current) clickedControl.current = null;
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('focusin', onFocusIn, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('focusin', onFocusIn, true);
    };
  }, []);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!active || e.defaultPrevented || e.altKey) return;

      // An open dialog covers the review, so shortcuts must not change it. Each
      // dialog closes itself on Escape; "?" also closes the shortcut list.
      if (document.querySelector('[role="dialog"]')) {
        if (e.key === '?' && showShortcutsOverlay) setShowShortcutsOverlay(false);
        return;
      }

      if (belongsToFocusedElement(e, clickedControl.current)) return;

      // Ctrl+E for export
      if ((e.ctrlKey || e.metaKey) && e.key === 'e') {
        e.preventDefault();
        onExport?.();
        return;
      }

      switch (e.key) {
        case 'Enter':
        case 'ArrowRight':
          if (e.ctrlKey || e.metaKey) break;
          e.preventDefault();
          nextItem();
          break;
        case 'ArrowLeft':
          if (e.ctrlKey || e.metaKey) break;
          e.preventDefault();
          prevItem();
          break;
        case 's':
        case 'S':
          if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            skipItem();
          }
          break;
        case 'A':
          if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            acceptAllDefaults();
          }
          break;
        case 'g':
        case 'G':
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            setShowGoToDialog(true);
          }
          break;
        case 'f':
        case 'F':
          if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
            e.preventDefault();
            onSuggest?.();
          }
          break;
        case 'r':
        case 'R':
          if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
            e.preventDefault();
            onReview?.();
          }
          break;
        case '?':
          e.preventDefault();
          setShowShortcutsOverlay(true);
          break;
      }
    },
    [active, showShortcutsOverlay, nextItem, prevItem, skipItem, acceptAllDefaults, onExport, onSuggest, onReview],
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const handleGoTo = useCallback(
    (index: number) => {
      goToItem(index);
      setShowGoToDialog(false);
    },
    [goToItem],
  );

  return { showGoToDialog, setShowGoToDialog, handleGoTo, totalItems, showShortcutsOverlay, setShowShortcutsOverlay };
}
