import {publicWriteStatement} from './public-write-sql.mjs';
import { HttpError, query } from './db.mjs';

export async function lockBooking(connection) {
  const [mutex] = await query(publicWriteStatement('bookingLock'), [], connection);
  if (!mutex) throw new HttpError(503, 'Booking is temporarily unavailable.');
}

export async function bookingConflict(instant, connection, excludeId = 0) {
  const [booking] = await query(
    publicWriteStatement('bookingConflict'),
    [instant, excludeId], connection
  );
  return Boolean(booking);
}
