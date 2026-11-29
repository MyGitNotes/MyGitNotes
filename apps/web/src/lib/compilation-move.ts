import { createContext, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, useContext, useLayoutEffect, useRef } from 'react';
import { PointerSensor, type PointerSensorOptions } from '@dnd-kit/core';

/**
 * A mouse or pen drag starts on the row or card header itself once the pointer has moved, so a click without movement
 * still clicks. Touch is left to the long-press touch sensor, so a finger on a row still scrolls the list.
 */
export class MousePenSensor extends PointerSensor {
  static override activators = [{ eventName: 'onPointerDown' as const, handler: (event: ReactPointerEvent, options: PointerSensorOptions) => event.nativeEvent.pointerType !== 'touch' && PointerSensor.activators[0].handler(event, options) }];
}

/** A touch drag waits for a long press, so a swipe across the rows scrolls them. */
export const TOUCH_DRAG_CONSTRAINT = { delay: 250, tolerance: 8 };

export type MoveAxis = 'vertical' | 'horizontal';

/** Alt with the arrow keys along the list's axis moves the focused row or card one place: -1 back, 1 forward. */
export function moveStep(event: Pick<ReactKeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'key'>, axis: MoveAxis): -1 | 1 | undefined {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const [back, forward] = axis === 'vertical' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
  return event.key === back ? -1 : event.key === forward ? 1 : undefined;
}

export const moveShortcuts = (axis: MoveAxis) => axis === 'vertical' ? 'Alt+ArrowUp Alt+ArrowDown' : 'Alt+ArrowLeft Alt+ArrowRight';

export interface Movable {
  id: string;
  /** A folder-grouped member moves only within its folder's chapter, as a drop does. */
  chapterId?: string;
}

/** The movable neighbour one place along `order`, or none at either end or across a chapter boundary. */
export function moveTarget<T extends Movable>(order: readonly T[], id: string, step: -1 | 1): T | undefined {
  const index = order.findIndex(entry => entry.id === id);
  const target = index < 0 ? undefined : order[index + step];
  return target && target.chapterId === order[index].chapterId ? target : undefined;
}

/** One keyboard move: `id` takes `target`'s place, as if dropped on it. The titles name it to assistive technology. */
export interface KeyboardMove {
  id: string;
  target: string;
  title: string;
  targetTitle: string;
  /** It now follows the target rather than preceding it. */
  after: boolean;
}

/** The compilation view's reorder, shared by drops and keyboard moves, for its contents rows and lane cards. */
export const CompilationMoveContext = createContext<((move: KeyboardMove) => void) | undefined>(undefined);
export const useCompilationMove = () => useContext(CompilationMoveContext);

/**
 * Keeps keyboard focus on a moved row or card: React may move its element in the DOM when the order changes, which drops
 * focus to the page. `keep` notes the element; once `order` changes it is focused again, unless focus went elsewhere.
 */
export function useKeptFocus(order: string): (element: HTMLElement) => void {
  const kept = useRef<{ element: HTMLElement; order: string; } | null>(null);
  useLayoutEffect(() => {
    const pending = kept.current;
    if (!pending || pending.order === order) return;
    kept.current = null;
    const current = document.activeElement;
    if (current !== pending.element && (!current || current === document.body) && pending.element.isConnected) pending.element.focus();
  }, [order]);
  return element => {
    kept.current = { element, order };
  };
}
