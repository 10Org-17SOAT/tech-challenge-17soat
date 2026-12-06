import type { UserRole } from '../roles/role.enum';

/**
 * The auth module's published contract for profiles.
 *
 * A profile (customer, mechanic, consultant, stock keeper) is not an identity
 * of its own: it is what a profile module keeps on top of a user account with
 * the matching role. Auth owns where that lives. Profile modules read and
 * write it through this port and never through the table, so auth can change
 * how profiles are stored without breaking them, and a profile module can be
 * extracted by swapping this port for an API.
 *
 * Every operation is scoped to one role: a user of another role is invisible,
 * the same way an unknown id is.
 *
 * Keep it narrow. A new way of finding profiles enters as a named field on
 * ProfileFilter, not as a free-form query parameter.
 */
export interface UserProfileRecord {
  userId: string;
  name: string;
  email: string;
  /** `null` until the profile module fills the profile in. */
  document: string | null;
  /** Shape is up to the profile module (a string for some, an object for others). */
  phone: unknown;
  /** Profile-specific data, opaque to auth. */
  attributes: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface ProfileChanges {
  name?: string;
  email?: string;
  document?: string;
  phone?: unknown;
  attributes?: Record<string, unknown>;
  /** Lets the profile keep the timestamp its entity already reports. */
  updatedAt?: Date;
}

export interface ProfileFilter {
  /** Case-insensitive partial match on the account name. */
  name?: string;
  document?: string;
  email?: string;
  /**
   * Profiles whose attributes contain this object (JSON containment, so
   * `{ specialties: ['engine'] }` matches any list holding 'engine'). Exact
   * match only — no operators.
   */
  attributesContaining?: Record<string, unknown>;
}

export interface ProfilePagination {
  page: number;
  limit: number;
}

export interface ProfilePage {
  items: UserProfileRecord[];
  total: number;
}

export interface UserProfileStore {
  /**
   * The active user with this id and role, whether or not the profile was
   * filled in yet (`document === null` tells).
   */
  findById(userId: string, role: UserRole): Promise<UserProfileRecord | null>;

  /** Same as findById for many ids at once. Unknown ids are left out. */
  findByIds(userIds: string[], role: UserRole): Promise<UserProfileRecord[]>;

  /** The active user of this role holding this document. */
  findByDocument(
    document: string,
    role: UserRole,
  ): Promise<UserProfileRecord | null>;

  /**
   * Active users of this role whose profile was filled in, oldest first.
   * Accounts created with the role but no profile yet are left out.
   */
  list(
    role: UserRole,
    filter: ProfileFilter,
    pagination: ProfilePagination,
  ): Promise<ProfilePage>;

  /**
   * Writes the profile of the user with this id and role, and leaves the
   * account active: registering a profile again on an account whose profile
   * was deleted brings the account back. With `onlyIfActive`, a deactivated
   * account is left alone and treated as missing instead.
   *
   * Resolves to `false` when there is no such user.
   *
   * @throws DocumentAlreadyTakenError when another active user holds the document.
   * @throws EmailAlreadyTakenError when another active user holds the email.
   */
  saveProfile(
    userId: string,
    role: UserRole,
    changes: ProfileChanges,
    options?: { onlyIfActive?: boolean },
  ): Promise<boolean>;

  /**
   * Soft-deletes the active user with this id and role — the account goes
   * with the profile. Resolves to `false` when there is no such user.
   */
  deactivate(userId: string, role: UserRole): Promise<boolean>;
}

export const USER_PROFILE_STORE = Symbol('USER_PROFILE_STORE');

export class DocumentAlreadyTakenError extends Error {
  constructor(
    readonly document: string | undefined,
    options?: ErrorOptions,
  ) {
    super('Another active user already holds this document.', options);
    this.name = 'DocumentAlreadyTakenError';
  }
}

export class EmailAlreadyTakenError extends Error {
  constructor(
    readonly email: string | undefined,
    options?: ErrorOptions,
  ) {
    super('Another active user already holds this email.', options);
    this.name = 'EmailAlreadyTakenError';
  }
}
