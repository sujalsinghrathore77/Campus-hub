import { expect, it, vi } from 'vitest';
import { subscribeVolunteerChanges } from './events';
it('releases both refresh subscriptions before remounting', () => {
  const target = new EventTarget(), oldRefresh = vi.fn(), currentRefresh = vi.fn();
  const unmount = subscribeVolunteerChanges(oldRefresh, target);
  unmount();
  const cleanup = subscribeVolunteerChanges(currentRefresh, target);
  target.dispatchEvent(new Event('campusevent:community-change'));
  expect(oldRefresh).not.toHaveBeenCalled();
  expect(currentRefresh).toHaveBeenCalledTimes(1);
  target.dispatchEvent(new Event('campusevent:volunteer-change'));
  expect(currentRefresh).toHaveBeenCalledTimes(2);
  cleanup();
  target.dispatchEvent(new Event('campusevent:community-change'));
  target.dispatchEvent(new Event('campusevent:volunteer-change'));
  expect(currentRefresh).toHaveBeenCalledTimes(2);
});
