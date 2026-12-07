import { HttpError, query } from './db.mjs';

export async function lockBooking(connection) {
  const [mutex] = await query('SELECT id FROM next_booking_mutex WHERE id=1 FOR UPDATE', [], connection);
  if (!mutex) throw new HttpError(503, 'Booking is temporarily unavailable.');
}

export async function bookingConflict(instant, connection, excludeId = 0) {
  const [booking] = await query(
    "SELECT id FROM appointments WHERE appointment_date=? AND status IN ('pending','confirmed') AND id<>? LIMIT 1 FOR UPDATE",
    [instant, excludeId], connection
  );
  return Boolean(booking);
}
