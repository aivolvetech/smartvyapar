import { useEffect, useRef } from 'react';

export type EscapeLayerKind = 'dropdown' | 'modal' | 'edit' | 'detail';

const PRIORITY: Record<EscapeLayerKind, number> = {
  dropdown: 1,
  modal: 2,
  edit: 3,
  detail: 4,
};

interface EscapeEntry {
  id: number;
  kind: EscapeLayerKind;
  order: number;
  handler: () => void;
}

let nextId = 1;
let nextOrder = 1;
const stack: EscapeEntry[] = [];
let attached = false;

function handleGlobalKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || stack.length === 0) return;

  // Pick highest-priority (lowest PRIORITY value), then most recently opened (highest order)
  let top = stack[0];
  for (let i = 1; i < stack.length; i += 1) {
    const candidate = stack[i];
    const pTop = PRIORITY[top.kind];
    const pCand = PRIORITY[candidate.kind];
    if (pCand < pTop || (pCand === pTop && candidate.order > top.order)) {
      top = candidate;
    }
  }

  event.preventDefault();
  top.handler();
}

function ensureListener() {
  if (attached || typeof window === 'undefined') return;
  window.addEventListener('keydown', handleGlobalKeyDown);
  attached = true;
}

/**
 * Registers a context-aware ESC handler in the centralized priority stack:
 * 1. dropdown -> 2. modal/drawer -> 3. active edit -> 4. record detail -> 5. list (no-op).
 */
export function useEscapeLayer(
  kind: EscapeLayerKind,
  active: boolean,
  handler: () => void,
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active) return;
    ensureListener();
    const id = nextId++;
    const entry: EscapeEntry = {
      id,
      kind,
      order: nextOrder++,
      handler: () => handlerRef.current(),
    };
    stack.push(entry);
    return () => {
      const idx = stack.findIndex((item) => item.id === id);
      if (idx !== -1) stack.splice(idx, 1);
    };
  }, [kind, active]);
}
