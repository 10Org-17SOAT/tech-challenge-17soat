import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const mechanicAvailability = pgTable(
  'mechanic_availability',
  {
    // The mechanic's account in auth's users, referenced by identity only: no
    // foreign key crosses into auth. Reads go through auth's profile store,
    // which only returns active users, so a row left behind by a deleted
    // account is ignored.
    userId: uuid('user_id').notNull().primaryKey(),
    availability: varchar('availability', { length: 16 }).notNull(),
    availableSince: timestamp('available_since', {
      withTimezone: true,
    }).notNull(),
    currentServiceOrderId: varchar('current_service_order_id', {
      length: 255,
    }),
  },
  (table) => [
    index('mechanic_availability_fifo_idx').on(
      table.availability,
      table.availableSince,
    ),
    check(
      'mechanic_availability_valid',
      sql`${table.availability} in ('AVAILABLE', 'ALLOCATED', 'OFF_DUTY', 'INACTIVE')`,
    ),
  ],
);
