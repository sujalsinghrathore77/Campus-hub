import { useState } from "react";
import { Button } from "../../components/ui";
import {
  BOOKING_RULES,
  bookingWindow,
  dateError,
  formatBookingDate,
  todayIST,
} from "./bookingCalendar";
export function BookingDatePicker({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (date: string) => void;
}) {
  const [date, setDate] = useState(selected);
  const { min, max } = bookingWindow();
  const error = dateError(date);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!dateError(date)) onSelect(date);
      }}
    >
      <label className="booking-calendar-field">
        Booking date
        <input
          type="date"
          value={date}
          min={min}
          max={max}
          onInput={(e) => setDate(e.currentTarget.value)}
          aria-describedby="date-window-help date-picker-error"
          aria-invalid={!!error}
        />
      </label>
      <p className="muted" id="date-window-help">
        {formatBookingDate(min)} – {formatBookingDate(max)}. Past dates and
        dates more than {BOOKING_RULES.horizonDays} days ahead are disabled. All
        dates use IST.
      </p>
      <p
        id="date-picker-error"
        className="error"
        role={error ? "alert" : undefined}
      >
        {error}
      </p>
      <div className="calendar-actions">
        <button
          type="button"
          className="chip"
          onClick={() => setDate(todayIST())}
        >
          Today
        </button>
        <Button disabled={!!error} type="submit">
          Select date
        </Button>
      </div>
    </form>
  );
}
