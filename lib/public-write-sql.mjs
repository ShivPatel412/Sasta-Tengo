import {sqlDialect} from './auth-sql.mjs';
const mysql=Object.freeze({
 contactLock:'INSERT INTO next_booking_mutex (id) VALUES (2) ON DUPLICATE KEY UPDATE id=2',
 contactDuplicate:'SELECT id FROM contacts WHERE email=? AND subject=? AND message=? AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 10 SECOND) LIMIT 1',
 activeService:'SELECT id FROM services WHERE id=? AND is_active=1 FOR UPDATE',
 bookingLock:'SELECT id FROM next_booking_mutex WHERE id=1 FOR UPDATE',
 bookingConflict:"SELECT id FROM appointments WHERE appointment_date=? AND status IN ('pending','confirmed') AND id<>? LIMIT 1 FOR UPDATE"
});
const postgres=Object.freeze({
 // DO UPDATE (rather than DO NOTHING) acquires and holds the mutex row lock.
 contactLock:'INSERT INTO next_booking_mutex (id) VALUES (2) ON CONFLICT (id) DO UPDATE SET id=EXCLUDED.id',
 // Use wall-clock time after waiting for the lock, not transaction start time.
 contactDuplicate:"SELECT id FROM contacts WHERE lower(email)=lower($1::text) AND lower(subject)=lower($2::text) AND lower(message)=lower($3::text) AND created_at>=clock_timestamp()-INTERVAL '10 seconds' LIMIT 1",
 activeService:'SELECT id FROM services WHERE id=$1 AND is_active IS TRUE FOR UPDATE',
 bookingLock:'SELECT id FROM next_booking_mutex WHERE id=1 FOR UPDATE',
 bookingConflict:"SELECT id FROM appointments WHERE appointment_date=$1::timestamptz AND status IN ('pending','confirmed') AND id<>$2 LIMIT 1 FOR UPDATE"
});
export function publicWriteStatement(name,dialect=sqlDialect()){
 const statements=dialect==='mysql'?mysql:dialect==='postgres'?postgres:null;
 if(!statements||!Object.hasOwn(statements,name))throw new Error('Unknown public write statement');
 return statements[name];
}
