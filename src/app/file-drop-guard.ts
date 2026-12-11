/**
 * Files dropped on the window. The desktop shell's window is configured with `dragDropEnabled: false`
 * (src-tauri/tauri.conf.json), so the web view hands file drops to the page as ordinary drag events instead of keeping
 * them for the shell's own drag-drop event, which nothing here listens to; that is what makes "Add a page" a drop target
 * in the app as it is in a browser. The other side of that setting: a file dropped anywhere else would make the web
 * view open the file in place of the app. This guard refuses those drops. A drop target that handles the event
 * (`preventDefault` in its own handler) is not affected, and drags that carry no file are left alone.
 */
export interface DropGuardTarget {
  addEventListener(type: 'dragover' | 'drop', listener: (e: DragEvent) => void): void;
  removeEventListener(type: 'dragover' | 'drop', listener: (e: DragEvent) => void): void;
}

const carriesFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');

/** Installs the guard; returns how to remove it. */
export function installFileDropGuard(target: DropGuardTarget): () => void {
  const guard = (e: DragEvent): void => {
    if (e.defaultPrevented || !carriesFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  };
  target.addEventListener('dragover', guard);
  target.addEventListener('drop', guard);
  return () => {
    target.removeEventListener('dragover', guard);
    target.removeEventListener('drop', guard);
  };
}
