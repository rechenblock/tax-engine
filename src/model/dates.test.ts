import { describe, expect, it } from 'vitest';
import { berlinDateOf, berlinDayEndAt, berlinMoments, berlinTimeOf, berlinTimestamp, isLocalDate } from './dates.js';

const intl = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });

describe('berlinDateOf', () => {
  it('equals the time-zone formatter around midnight and the daylight-saving switches', () => {
    const moments = [
      '2024-03-30T22:59:59.999Z', // 23:59:59 CET
      '2024-03-30T23:00:00Z', // 00:00 CET on 31.03.
      '2024-03-31T00:59:59Z', // just before the switch to CEST
      '2024-03-31T01:00:00Z', // 03:00 CEST
      '2024-03-31T21:59:59Z', // 23:59:59 CEST
      '2024-03-31T22:00:00Z', // 00:00 CEST on 01.04.
      '2024-10-27T00:59:59Z', // 02:59:59 CEST
      '2024-10-27T01:00:00Z', // 02:00 CET (back)
      '2024-10-27T22:59:59Z',
      '2024-10-27T23:00:00Z', // 00:00 CET on 28.10.
      '2016-12-31T23:00:00Z', // New Year in Berlin
      '2016-12-31T22:59:59Z',
      '2028-02-28T23:00:00Z', // 29.02.2028
    ].map(Date.parse);
    for (const t of moments) {
      expect(berlinDateOf(t)).toBe(intl.format(new Date(t)));
      expect(berlinDateOf(t)).toBe(intl.format(new Date(t))); // from the cache
    }
  });

  it('equals the formatter for random moments over 30 years', () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 20_000; i++) {
      const t = Date.UTC(2005, 0, 1) + Math.floor(rnd() * 30 * 365.25 * 86_400_000);
      expect(berlinDateOf(t)).toBe(intl.format(new Date(t)));
    }
  });
});

describe('berlinDayEndAt', () => {
  it('is the last moment of the German day, in winter and in summer time', () => {
    expect(new Date(berlinDayEndAt('2024-01-15')).toISOString()).toBe('2024-01-15T22:59:59.999Z');
    expect(new Date(berlinDayEndAt('2024-07-15')).toISOString()).toBe('2024-07-15T21:59:59.999Z');
    // the day summer time begins and the day it ends
    expect(berlinDateOf(berlinDayEndAt('2024-03-31'))).toBe('2024-03-31');
    expect(berlinDateOf(berlinDayEndAt('2024-03-31') + 1)).toBe('2024-04-01');
    expect(berlinDateOf(berlinDayEndAt('2024-10-27') + 1)).toBe('2024-10-28');
  });
});

describe('berlinTimestamp', () => {
  const iso = (date: string, time?: string) => new Date(berlinTimestamp(date, time)).toISOString();

  it('is the moment a German clock showed that time, in winter and in summer', () => {
    expect(iso('2024-01-15', '10:30')).toBe('2024-01-15T09:30:00.000Z');
    expect(iso('2024-07-15', '00:15:07')).toBe('2024-07-14T22:15:07.000Z');
    expect(iso('2024-07-15')).toBe('2024-07-15T10:00:00.000Z');
  });

  it('takes the first of the hour that comes twice, and the hour after the one left out', () => {
    expect(iso('2024-10-27', '02:30')).toBe('2024-10-27T00:30:00.000Z');
    expect(iso('2024-10-27', '03:00')).toBe('2024-10-27T02:00:00.000Z');
    expect(iso('2024-03-31', '02:30')).toBe('2024-03-31T01:30:00.000Z'); // 03:30, the clocks have moved
  });

  it('keeps milliseconds', () => {
    expect(iso('2024-01-15', '10:30:07.283')).toBe('2024-01-15T09:30:07.283Z');
    expect(iso('2024-07-15', '10:30:07.5')).toBe('2024-07-15T08:30:07.500Z');
    expect(iso('2024-03-31', '02:30:00.5')).toBe('2024-03-31T01:30:00.500Z');
  });

  it('there are two moments in the hour that comes twice and none in the one left out', () => {
    const all = (date: string, time: string) => berlinMoments(date, time).map((at) => new Date(at).toISOString());
    expect(all('2025-10-26', '02:30')).toEqual(['2025-10-26T00:30:00.000Z', '2025-10-26T01:30:00.000Z']);
    expect(all('2025-03-30', '02:30')).toEqual([]);
    expect(all('2025-03-30', '03:30')).toEqual(['2025-03-30T01:30:00.000Z']);
    expect(all('2025-12-31', '23:59:59')).toEqual(['2025-12-31T22:59:59.000Z']);
  });

  it('undoes berlinDateOf and berlinTimeOf for every hour of a year but the one that comes twice', () => {
    const wrong: string[] = [];
    for (let at = Date.UTC(2024, 0, 1); at < Date.UTC(2025, 0, 1); at += 3_600_000) if (berlinTimestamp(berlinDateOf(at), berlinTimeOf(at)) !== at) wrong.push(new Date(at).toISOString());
    expect(wrong).toEqual(['2024-10-27T01:00:00.000Z']);
  });
});

describe('isLocalDate', () => {
  it('is a day the calendar has, written with four, two and two digits', () => {
    for (const day of ['2024-02-29', '2025-01-31', '2000-02-29', '2025-12-31']) expect(isLocalDate(day), day).toBe(true);
    for (const text of ['2025-02-29', '1900-02-29', '2025-02-30', '2025-04-31', '2025-13-01', '2025-00-10', '2025-01-00', '2025-1-1', '01.01.2025', '12025-01-01', '2025-01-01T10:00:00Z', '']) expect(isLocalDate(text), text).toBe(false);
  });
});
