import { DateTime } from 'luxon';

export const APP_TIME_ZONE = 'Europe/Belgrade';

export const TIME_SLOTS = [
  '07:00',
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '16:00',
  '17:00',
  '18:00',
  '19:00',
  '20:00',
  '21:00',
];

export function toUtcIso(date: string, time: string) {
  return DateTime.fromISO(`${date}T${time}`, {
    zone: APP_TIME_ZONE,
  })
    .toUTC()
    .toISO();
}

// weekday po luxon-u: 1 = ponedeljak ... 7 = nedelja
// Pravila moraju da odgovaraju backendu (validateSlot)
export function isSlotOpen(weekday: number, time: string) {
  if (weekday === 7) return false; // nedelja je zatvoreno

  if (weekday === 6) {
    return ['07:00', '08:00', '09:00', '10:00', '11:00'].includes(time); // subota do 12h
  }

  if (weekday === 5) {
    return time !== '21:00'; // petkom nema termina u 21h
  }

  return true;
}

// Termini koji se nude za izabrani datum (yyyy-MM-dd)
export function getSlotOptions(date: string) {
  const dt = DateTime.fromISO(date, { zone: APP_TIME_ZONE });

  if (!dt.isValid) {
    return TIME_SLOTS;
  }

  return TIME_SLOTS.filter((slot) => isSlotOpen(dt.weekday, slot));
}
