import { describe, expect, it } from 'vitest';
import { EMBED_ORIGIN, embedUrl, parseTimeText, parseVideoLink, readPlayerMessage, usableEnd, watchUrl } from './youtube.ts';

const ID = 'PhgZDrnb6D0';

describe('embedUrl', () => {
  it('is the no-cookie embed with the id, the start, the end and the player flags', () => {
    const u = new URL(embedUrl(ID, { startSec: 83, endSec: 95 }, null));
    expect(u.origin).toBe('https://www.youtube-nocookie.com');
    expect(u.pathname).toBe(`/embed/${ID}`);
    expect(u.searchParams.get('start')).toBe('83');
    expect(u.searchParams.get('end')).toBe('95');
    expect(u.searchParams.get('autoplay')).toBe('1');
    expect(u.searchParams.get('rel')).toBe('0');
    expect(u.searchParams.get('playsinline')).toBe('1');
    expect(u.searchParams.get('enablejsapi')).toBe('1');
    expect(u.searchParams.has('origin')).toBe(false);
    expect(EMBED_ORIGIN).toBe('https://www.youtube-nocookie.com');
  });
  it('leaves out an unknown start and an end that is not after the start', () => {
    expect(embedUrl(ID, { startSec: null, endSec: null }, null)).not.toMatch(/start=|end=/);
    expect(embedUrl(ID, { startSec: 40, endSec: 30 }, null)).not.toMatch(/end=/);
    expect(embedUrl(ID, { startSec: 40, endSec: 40 }, null)).not.toMatch(/end=/);
    expect(usableEnd({ startSec: null, endSec: 12 })).toBe(12);
    expect(usableEnd({ startSec: 12, endSec: 5 })).toBeNull();
  });
  it('names the page origin only for an http(s) one', () => {
    expect(new URL(embedUrl(ID, { startSec: 1, endSec: null }, 'https://app.example')).searchParams.get('origin')).toBe('https://app.example');
    expect(embedUrl(ID, { startSec: 1, endSec: null }, 'tauri://localhost')).not.toMatch(/origin=/);
  });
  it('refuses an id that is not one', () => {
    expect(() => embedUrl('x"><script>', { startSec: null, endSec: null }, null)).toThrow();
  });
});

describe('watchUrl', () => {
  it('opens the watch page at the start', () => {
    expect(watchUrl(ID, 90)).toBe(`https://www.youtube.com/watch?v=${ID}&t=90s`);
    expect(watchUrl(ID, null)).toBe(`https://www.youtube.com/watch?v=${ID}`);
    expect(watchUrl(ID, 0)).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });
});

describe('parseTimeText', () => {
  it.each([
    ['90', 90],
    ['90s', 90],
    ['1m30s', 90],
    ['1h2m3s', 3723],
    ['2m', 120],
  ])('%s is %i seconds', (t, n) => expect(parseTimeText(t)).toBe(n));
  it.each(['', 'abc', '-5', '1.5', '1x', 'm', '9999999'])('%j is not a time', (t) => expect(parseTimeText(t)).toBeNull());
});

describe('parseVideoLink: what is accepted', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, null],
    [`https://youtube.com/watch?v=${ID}&t=75`, 75],
    [`https://m.youtube.com/watch?v=${ID}&t=1m5s`, 65],
    [`https://youtu.be/${ID}`, null],
    [`https://youtu.be/${ID}?t=30`, 30],
    [`https://youtu.be/${ID}?si=abcdef&t=30s`, 30],
    [`https://www.youtube.com/watch?v=${ID}&start=12`, 12],
    [`https://www.youtube-nocookie.com/embed/${ID}?start=45`, 45],
    [`https://youtube.com/shorts/${ID}`, null],
    [`https://www.youtube.com/watch?v=${ID}#t=20`, 20],
    [`  https://youtu.be/${ID}  `, null],
  ])('%s', (link, start) => {
    expect(parseVideoLink(link)).toEqual({ videoId: ID, startSec: start });
  });
});

describe('parseVideoLink: what is refused', () => {
  const hostile = [
    'https://youtube.com.evil.example/watch?v=PhgZDrnb6D0',
    'https://evil.example/youtube.com/watch?v=PhgZDrnb6D0',
    'https://evilyoutube.com/watch?v=PhgZDrnb6D0',
    'https://youtube.com@evil.example/watch?v=PhgZDrnb6D0',
    'https://www.youtube.com:evil@evil.example/watch?v=PhgZDrnb6D0',
    'https://user@www.youtube.com/watch?v=PhgZDrnb6D0',
    'https://user:pass@youtu.be/PhgZDrnb6D0',
    'https://youtu.be:8443/PhgZDrnb6D0',
    'https://youtu.be.evil.example/PhgZDrnb6D0',
    'https://youtube.com.:443@evil.example/PhgZDrnb6D0',
    'https://youtube.com\\@evil.example/watch?v=PhgZDrnb6D0',
    'https://evil.example\\.youtube.com/watch?v=PhgZDrnb6D0',
    'https://www.youtube.com%2f@evil.example/watch?v=PhgZDrnb6D0',
    'https://www.yоutube.com/watch?v=PhgZDrnb6D0',
    'https://www.youtube.com./watch?v=PhgZDrnb6D0',
    'https://1.2.3.4/watch?v=PhgZDrnb6D0',
    'http://www.youtube.com/watch?v=PhgZDrnb6D0',
    'http://youtu.be/PhgZDrnb6D0',
    'ftp://youtu.be/PhgZDrnb6D0',
    'javascript:alert(1)',
    'javascript://youtube.com/%0aalert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    '//youtu.be/PhgZDrnb6D0',
    'youtu.be/PhgZDrnb6D0',
    'www.youtube.com/watch?v=PhgZDrnb6D0',
    'PhgZDrnb6D0',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=PhgZDrnb6D0aaaa',
    'https://www.youtube.com/watch?v=<script>alert(1)</script>',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/playlist?list=PLabcdefghijk',
    'https://www.youtube.com/watch?v=PhgZDrnb6D0 https://evil.example',
    'https://www.youtube.com/watch?v=PhgZDrnb6D0\nhttps://evil.example',
    'https://www.google.com/url?q=https://www.youtube.com/watch?v=PhgZDrnb6D0',
    'https://music.youtube.com/watch?v=PhgZDrnb6D0',
    'https://youtube.com.evil.example',
    '',
    '   ',
  ];
  it.each(hostile)('%j', (link) => {
    expect(parseVideoLink(link)).toBeNull();
  });
  it('keeps a start out of range out, and an overlong link out', () => {
    expect(parseVideoLink(`https://youtu.be/${ID}?t=99999999`)).toEqual({ videoId: ID, startSec: null });
    expect(parseVideoLink(`https://youtu.be/${ID}?${'a'.repeat(400)}`)).toBeNull();
  });
});

describe('readPlayerMessage', () => {
  it('reads the player events from a string or an object', () => {
    expect(readPlayerMessage(JSON.stringify({ event: 'onReady' }))).toEqual({ kind: 'alive' });
    expect(readPlayerMessage(JSON.stringify({ event: 'onStateChange', info: 1 }))).toEqual({ kind: 'alive' });
    expect(readPlayerMessage(JSON.stringify({ event: 'infoDelivery', info: { currentTime: 12.5, playerState: 1 } }))).toEqual({ kind: 'time', sec: 12.5 });
    expect(readPlayerMessage({ event: 'infoDelivery', info: { volume: 100 } })).toEqual({ kind: 'alive' });
    expect(readPlayerMessage(JSON.stringify({ event: 'onError', info: 153 }))).toEqual({ kind: 'error', code: 153 });
    expect(readPlayerMessage({ event: 'onError' })).toEqual({ kind: 'error', code: null });
  });
  it('ignores what is not a player message', () => {
    expect(readPlayerMessage('hello')).toBeNull();
    expect(readPlayerMessage(null)).toBeNull();
    expect(readPlayerMessage(42)).toBeNull();
    expect(readPlayerMessage({ event: 'somethingElse' })).toBeNull();
    expect(readPlayerMessage(JSON.stringify({ event: 'infoDelivery', info: { currentTime: -3 } }))).toEqual({ kind: 'alive' });
  });
});
