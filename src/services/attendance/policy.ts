// Demo policy placeholders pending college approval.
export const policy = {
  earlyMax: 120,
  lateMax: 60,
  roundsMax: 4,
  replySeconds: 120,
};
export const demoSchedule: Record<
  string,
  { venue: string; from: string; to: string; label: string }
> = {
  stage: {
    venue: "Main Auditorium",
    from: "14:00",
    to: "18:00",
    label: "2–6 PM",
  },
  ushers: {
    venue: "Main Auditorium",
    from: "16:00",
    to: "20:00",
    label: "4–8 PM",
  },
  crew: {
    venue: "ECE Seminar Hall",
    from: "14:00",
    to: "18:00",
    label: "2–6 PM",
  },
  hack: {
    venue: "ANA Seminar Hall",
    from: "09:00",
    to: "13:00",
    label: "9 AM–1 PM",
  },
};
