/**
 * Hands photos taken from the + button to the editor. The camera opens from
 * the tab bar (a tap has to open it directly, or the phone blocks it), but
 * the photo belongs to the editor page, which may not have mounted yet when
 * the camera returns. So the files wait here until the editor takes them.
 */
type Listener = (files: File[]) => void;

let waiting: File[] = [];
const listeners = new Set<Listener>();

export function offerCapture(files: File[]) {
  if (files.length === 0) return;
  if (listeners.size > 0) listeners.forEach((l) => l(files));
  else waiting = files;
}

/** Gets any files already waiting, then each later capture. Returns an unsubscribe. */
export function takeCaptures(onFiles: Listener) {
  if (waiting.length > 0) {
    const files = waiting;
    waiting = [];
    onFiles(files);
  }
  listeners.add(onFiles);
  return () => {
    listeners.delete(onFiles);
  };
}
