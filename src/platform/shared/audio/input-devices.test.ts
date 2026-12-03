import { describe, expect, it } from 'vitest';
import { inputsNamed, labelInputs, readChoice, webInputs } from './input-devices.ts';
import { routeKeyOf } from './route.ts';

const dev = (deviceId: string, label: string, groupId = deviceId, kind = 'audioinput') => ({ kind, deviceId, label, groupId });

describe('webInputs', () => {
  it('keeps real microphones only: no outputs, no blank ids, no "default" or "communications" entries, no repeats', () => {
    const all = [
      dev('default', 'Default - Built-in Microphone', 'g1'),
      dev('communications', 'Communications - Built-in Microphone', 'g1'),
      dev('id-a', 'Built-in Microphone', 'g1'),
      dev('id-b', 'USB Microphone', 'g2'),
      dev('id-b', 'USB Microphone', 'g2'),
      dev('', '', '', 'audioinput'),
      dev('out-1', 'Speakers', 'g3', 'audiooutput'),
      dev('cam', 'Camera', 'g4', 'videoinput'),
    ];
    expect(webInputs(all)).toEqual([
      { id: 'id-a', label: 'Built-in Microphone', isDefault: true },
      { id: 'id-b', label: 'USB Microphone', isDefault: false },
    ]);
  });

  it('marks nothing as the default when the browser has no "default" entry', () => {
    expect(webInputs([dev('id-a', 'A'), dev('id-b', 'B')]).map((d) => d.isDefault)).toEqual([false, false]);
  });

  it('a browser that has not been allowed the microphone lists blank devices, which read as nothing to show', () => {
    const blank = webInputs([dev('', ''), dev('', '')]);
    expect(blank).toEqual([]);
    expect(inputsNamed(blank)).toBe(false);
    expect(inputsNamed(webInputs([dev('id-a', '')]))).toBe(false);
    expect(inputsNamed(webInputs([dev('id-a', 'A')]))).toBe(true);
  });
});

describe('labelInputs', () => {
  const d = (id: string, label: string) => ({ id, label, isDefault: false });

  it('tells equal names apart on screen and leaves ids and distinct names alone', () => {
    expect(labelInputs([d('1', 'USB microphone'), d('2', 'Headset'), d('3', 'USB microphone'), d('4', 'USB microphone')])).toEqual([
      d('1', 'USB microphone'),
      d('2', 'Headset'),
      d('3', 'USB microphone (2)'),
      d('4', 'USB microphone (3)'),
    ]);
  });
});

describe('readChoice', () => {
  const named = [
    { id: 'a', label: 'A', isDefault: true },
    { id: 'b', label: 'B', isDefault: false },
  ];

  it('no choice is the default; a listed choice stands; a choice that is not listed is gone', () => {
    expect(readChoice(named, null)).toEqual({ id: null, gone: false });
    expect(readChoice(named, 'b')).toEqual({ id: 'b', gone: false });
    expect(readChoice(named, 'c')).toEqual({ id: null, gone: true });
  });

  it('judges nothing while the platform cannot name devices', () => {
    expect(readChoice([], 'c')).toEqual({ id: 'c', gone: false });
    expect(readChoice(named.map((d) => ({ ...d, label: '' })), 'c')).toEqual({ id: 'c', gone: false });
  });
});

describe('the route key follows the microphone', () => {
  it('two microphones with different names have different route keys, and the same name gives the same one', () => {
    const k = (label: string) => routeKeyOf(label, 'speakers', 48000, 'macos');
    expect(k('Built-in Microphone')).not.toBe(k('USB Microphone'));
    expect(k('Default - Built-in Microphone')).toBe(k('Built-in Microphone'));
  });
});
