/**
 * The microphone list, made the same way on every platform: what a browser's `enumerateDevices` gives, the labels shown
 * to a person, and the remembered choice read against what is plugged in now. Pure; no DOM, no storage.
 *
 * Identity. A device is told apart by its `id` (the browser's `deviceId`; native: the OS device id), never by its label:
 * two microphones of one make share a label. The label is for people. `labelInputs` keeps two equal labels apart on
 * screen ("USB microphone", "USB microphone (2)"); the id is what is stored and what is opened.
 */
import type { AudioInputDevice } from '../../../core/platform.ts';
import { normalizeInputLabel } from './route.ts';

/** The subset of `MediaDeviceInfo` read here. */
export interface MediaDeviceInfoLike {
  kind: string;
  deviceId: string;
  label: string;
  groupId?: string;
}

/** Chrome lists the system default and the communications device as extra entries beside the real ones; they are not devices. */
const VIRTUAL_IDS: ReadonlySet<string> = new Set(['default', 'communications']);

/**
 * The real audio inputs of `enumerateDevices()`: no virtual entries, no entry without an id (a browser that has not been
 * allowed the microphone lists blank ones), labels without Chrome's "Default - " prefix. `isDefault` marks the real
 * device that shares a group with the browser's "default" entry, when there is one.
 */
export function webInputs(all: readonly MediaDeviceInfoLike[]): AudioInputDevice[] {
  const inputs = all.filter((d) => d.kind === 'audioinput' && d.deviceId !== '');
  const defaultGroup = inputs.find((d) => d.deviceId === 'default')?.groupId;
  const seen = new Set<string>();
  const out: AudioInputDevice[] = [];
  for (const d of inputs) {
    if (VIRTUAL_IDS.has(d.deviceId) || seen.has(d.deviceId)) continue;
    seen.add(d.deviceId);
    out.push({ id: d.deviceId, label: normalizeInputLabel(d.label), isDefault: defaultGroup !== undefined && defaultGroup !== '' && d.groupId === defaultGroup });
  }
  return out;
}

/** True when every device has a label: the browser has allowed the microphone, so names can be shown. */
export function inputsNamed(list: readonly AudioInputDevice[]): boolean {
  return list.length > 0 && list.every((d) => d.label !== '');
}

/** Labels that tell equal names apart: the second "USB microphone" reads "USB microphone (2)". Ids are not touched. */
export function labelInputs(list: readonly AudioInputDevice[]): AudioInputDevice[] {
  const count = new Map<string, number>();
  return list.map((d) => {
    const n = (count.get(d.label) ?? 0) + 1;
    count.set(d.label, n);
    return n === 1 ? d : { ...d, label: `${d.label} (${n})` };
  });
}

/**
 * The remembered choice read against what is plugged in. `id` is the device to show as chosen: the remembered one when it
 * is listed, else null (the default). `gone` says the remembered one is not listed. Nothing is judged while the list is
 * empty or unnamed (a browser before the microphone is allowed cannot say what is there).
 */
export function readChoice(list: readonly AudioInputDevice[], saved: string | null): { id: string | null; gone: boolean } {
  if (saved === null || !inputsNamed(list)) return { id: saved, gone: false };
  return list.some((d) => d.id === saved) ? { id: saved, gone: false } : { id: null, gone: true };
}
