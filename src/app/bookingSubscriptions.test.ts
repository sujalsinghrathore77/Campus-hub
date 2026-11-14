import {it,expect,vi} from "vitest";
import {subscribeBookingRefresh} from "./bookingSubscriptions";
it.each(["storage","campusevent:community-change"])("refreshes once after unmount/remount for %s", event => {
  const target=new EventTarget(),refresh=vi.fn();
  const unmount=subscribeBookingRefresh(target,refresh);
  unmount(); const secondUnmount=subscribeBookingRefresh(target,refresh);
  target.dispatchEvent(new Event(event)); expect(refresh).toHaveBeenCalledTimes(1);
  secondUnmount(); target.dispatchEvent(new Event(event)); expect(refresh).toHaveBeenCalledTimes(1);
});
