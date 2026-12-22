import { describe, expect, it } from 'vitest';
import { threadDatesError } from '../lib/thread-dates';

describe('threadDatesError', () => {
  it('refuses a surgery before the injury (Edwards: injury 10-29, surgery left at 10-01)', () => {
    expect(threadDatesError('2026-10-29', '2026-10-01')).toMatch(/before the injury/);
  });
  it('allows the same day, a later surgery, and a missing date', () => {
    expect(threadDatesError('2026-10-29', '2026-10-29')).toBeNull();
    expect(threadDatesError('2026-10-26', '2026-10-29')).toBeNull();
    expect(threadDatesError('', '2026-10-29')).toBeNull();
    expect(threadDatesError('2026-10-29', undefined)).toBeNull();
  });
});
