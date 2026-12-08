import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  sql,
} from 'drizzle-orm';
import { DATABASE_CONNECTION } from '../../../../shared/config/database/database.constants';
import type { DrizzleDatabase } from '../../../../shared/config/database/drizzle.provider';
import type { UserRole } from '../../roles/role.enum';
import {
  DocumentAlreadyTakenError,
  EmailAlreadyTakenError,
  type ProfileChanges,
  type ProfileFilter,
  type ProfilePage,
  type ProfilePagination,
  type UserProfileRecord,
  type UserProfileStore,
} from '../../public/user-profile-store';
import { uniqueViolationConstraint } from './unique-violation';
import { users } from './schema';

const DOCUMENT_UNIQUE_INDEX = 'users_document_active_unique';
const EMAIL_UNIQUE_INDEX = 'users_email_active_unique';

const profileSelection = {
  userId: users.user_id,
  name: users.name,
  email: users.email,
  document: users.document,
  phone: users.phone,
  attributes: users.attributes,
  createdAt: users.created_at,
  updatedAt: users.updated_at,
  deletedAt: users.deleted_at,
};

const activeWithRole = (role: UserRole) =>
  and(eq(users.role_id, role), isNull(users.deleted_at));

@Injectable()
export class DrizzleUserProfileStore implements UserProfileStore {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: DrizzleDatabase,
  ) {}

  async findById(
    userId: string,
    role: UserRole,
  ): Promise<UserProfileRecord | null> {
    const rows = await this.db
      .select(profileSelection)
      .from(users)
      .where(and(eq(users.user_id, userId), activeWithRole(role)))
      .limit(1);
    return rows[0] ?? null;
  }

  async findByIds(
    userIds: string[],
    role: UserRole,
  ): Promise<UserProfileRecord[]> {
    if (userIds.length === 0) return [];
    return this.db
      .select(profileSelection)
      .from(users)
      .where(and(inArray(users.user_id, userIds), activeWithRole(role)));
  }

  async findByDocument(
    document: string,
    role: UserRole,
  ): Promise<UserProfileRecord | null> {
    const rows = await this.db
      .select(profileSelection)
      .from(users)
      .where(and(eq(users.document, document), activeWithRole(role)))
      .limit(1);
    return rows[0] ?? null;
  }

  async list(
    role: UserRole,
    filter: ProfileFilter,
    { page, limit }: ProfilePagination,
  ): Promise<ProfilePage> {
    // The same predicate feeds both queries so `total` matches the filtered page.
    const where = and(
      activeWithRole(role),
      // Skips users created with this role whose profile was not filled yet.
      isNotNull(users.document),
      filter.name ? ilike(users.name, `%${filter.name}%`) : undefined,
      filter.document ? eq(users.document, filter.document) : undefined,
      filter.email ? eq(users.email, filter.email) : undefined,
      filter.attributesContaining
        ? sql`${users.attributes} @> ${JSON.stringify(filter.attributesContaining)}::jsonb`
        : undefined,
    );

    const [items, [{ total }]] = await Promise.all([
      this.db
        .select(profileSelection)
        .from(users)
        .where(where)
        .orderBy(asc(users.created_at), asc(users.user_id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(users).where(where),
    ]);
    return { items, total };
  }

  async saveProfile(
    userId: string,
    role: UserRole,
    changes: ProfileChanges,
    { onlyIfActive = false }: { onlyIfActive?: boolean } = {},
  ): Promise<boolean> {
    try {
      const updated = await this.db
        .update(users)
        .set({
          name: changes.name,
          email: changes.email,
          document: changes.document,
          phone: changes.phone,
          attributes: changes.attributes,
          updated_at: changes.updatedAt,
          ...(onlyIfActive ? {} : { deleted_at: null }),
        })
        .where(
          and(
            eq(users.user_id, userId),
            onlyIfActive ? activeWithRole(role) : eq(users.role_id, role),
          ),
        )
        .returning({ id: users.user_id });
      return updated.length > 0;
    } catch (error) {
      const constraint = uniqueViolationConstraint(error);
      if (constraint === DOCUMENT_UNIQUE_INDEX) {
        throw new DocumentAlreadyTakenError(changes.document, {
          cause: error,
        });
      }
      if (constraint === EMAIL_UNIQUE_INDEX) {
        throw new EmailAlreadyTakenError(changes.email, { cause: error });
      }
      throw error;
    }
  }

  async deactivate(userId: string, role: UserRole): Promise<boolean> {
    const now = new Date();
    const updated = await this.db
      .update(users)
      .set({ deleted_at: now, updated_at: now })
      .where(and(eq(users.user_id, userId), activeWithRole(role)))
      .returning({ id: users.user_id });
    return updated.length > 0;
  }
}
