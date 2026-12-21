export const CALENDAR_API_MESSAGE = 'calendar-api';

export interface CalendarTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}

export interface CalendarEvent {
  id?: string;
  summary?: string;
  description?: string;
  start?: CalendarTime;
  end?: CalendarTime;
  recurrence?: string[];
  recurringEventId?: string;
  originalStartTime?: CalendarTime;
}

export type CalendarBody = Record<string, unknown>;

export type CalendarCall =
  | { type: typeof CALENDAR_API_MESSAGE; action: 'get'; calendarId: string; eventId: string }
  | { type: typeof CALENDAR_API_MESSAGE; action: 'patch'; calendarId: string; eventId: string; body: CalendarBody }
  | { type: typeof CALENDAR_API_MESSAGE; action: 'insert'; calendarId: string; body: CalendarBody };

export type CalendarRequest = CalendarCall & { loginHint?: string };

export type CalendarFailure = 'not-enabled' | 'bad-request' | 'no-token' | 'auth' | 'forbidden' | 'not-found' | 'http' | 'network';

export type CalendarAnswer = { ok: true; event: CalendarEvent; master?: CalendarEvent } | { ok: false; reason: CalendarFailure; status?: number };
