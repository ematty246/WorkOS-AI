/**
 * Tracks the open <dialog> elements rendered by components/ui.tsx Modal.
 *
 * Modal uses dialog.showModal(), which makes everything outside the top-most
 * dialog inert. The persistent AI command bar portals itself into the top-most
 * open dialog so the owner can keep typing or dictating follow-up commands
 * ("his phone number is …") while an existing form is open.
 */
const stack: HTMLDialogElement[] = [];
const listeners = new Set<() => void>();
let top: HTMLDialogElement | null = null;

function emit() {
  top = stack.at(-1) ?? null;
  for (const listener of listeners) listener();
}

export function pushOverlay(dialog: HTMLDialogElement) {
  if (!stack.includes(dialog)) stack.push(dialog);
  emit();
}
export function popOverlay(dialog: HTMLDialogElement) {
  const index = stack.indexOf(dialog);
  if (index !== -1) stack.splice(index, 1);
  emit();
}
export const topOverlay = () => top;
export function subscribeOverlay(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
