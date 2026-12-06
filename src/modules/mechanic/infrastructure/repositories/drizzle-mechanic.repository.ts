import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, ne } from 'drizzle-orm';
import { DATABASE_CONNECTION } from '../../../../shared/config/database/database.constants';
import type { DrizzleDatabase } from '../../../../shared/config/database/drizzle.provider';
import { UserRole } from '../../../auth/public/roles';
import {
  DocumentAlreadyTakenError,
  EmailAlreadyTakenError,
  USER_PROFILE_STORE,
  type UserProfileRecord,
  type UserProfileStore,
} from '../../../auth/public/user-profile-store';
import { Mechanic } from '../../domain/mechanic.entity';
import {
  type ClaimFilter,
  type DeactivateResult,
  type FindMechanicsFilters,
  type FindMechanicsParams,
  type MechanicRepository,
  type PaginatedResult,
} from '../../domain/repository/mechanic.repository';
import {
  DuplicateCpfException,
  DuplicateEmailException,
} from '../../domain/exceptions/mechanic.exceptions';
import { MECHANIC_AVAILABILITY } from '../../domain/value-objects/mechanic-availability.enum';
import type { Specialty } from '../../domain/value-objects/specialty.enum';
import { mechanicAvailability } from '../persistence/mechanic.schema';
import { MechanicMapper } from '../mappers/mechanic.mapper';

const ROLE = UserRole.MECHANIC;

type AvailabilityRow = typeof mechanicAvailability.$inferSelect;

/**
 * A mechanic is the profile auth keeps for a MECHANIC account, read and
 * written through auth's USER_PROFILE_STORE, plus the availability row this
 * module owns. Nothing here touches auth's tables: what used to be a join is
 * two reads, matched by user id.
 */
@Injectable()
export class DrizzleMechanicRepository implements MechanicRepository {
  constructor(
    @Inject(DATABASE_CONNECTION)
    private readonly db: DrizzleDatabase,
    @Inject(USER_PROFILE_STORE)
    private readonly profiles: UserProfileStore,
  ) {}

  // Profile first: a duplicate CPF or email must fail before any availability
  // row exists. Saving leaves the account active, so a mechanic that is
  // already deactivated (test seeding) is deactivated again last.
  async save(mechanic: Mechanic): Promise<Mechanic> {
    const row = MechanicMapper.toPersistence(mechanic);

    const found = await this.writeProfile(mechanic, row.profile);
    if (!found) {
      throw new Error('Mechanic user does not exist or has another role.');
    }
    await this.db
      .insert(mechanicAvailability)
      .values(row.availability)
      .onConflictDoUpdate({
        target: mechanicAvailability.userId,
        set: {
          availability: row.availability.availability,
          availableSince: row.availability.availableSince,
          currentServiceOrderId: row.availability.currentServiceOrderId,
        },
      });
    if (mechanic.getDeletedAt()) {
      await this.profiles.deactivate(mechanic.getUserId(), ROLE);
    }

    return mechanic;
  }

  async findById(id: string): Promise<Mechanic | null> {
    const [profile, availability] = await Promise.all([
      this.profiles.findById(id, ROLE),
      this.availabilityOf(id),
    ]);
    return profile && availability
      ? MechanicMapper.toDomain(profile, availability)
      : null;
  }

  async findByUserId(userId: string): Promise<Mechanic | null> {
    return this.findById(userId);
  }

  async updateProfile(mechanic: Mechanic): Promise<Mechanic | null> {
    const row = MechanicMapper.toPersistence(mechanic);
    const found = await this.writeProfile(mechanic, row.profile, {
      onlyIfActive: true,
    });
    return found ? mechanic : null;
  }

  // Filtering and paging happen here, after matching the two reads: the
  // queue order comes from availability, the name and specialty from the
  // profile. A workshop has tens of mechanics, not thousands.
  async findMany(
    params: FindMechanicsParams,
  ): Promise<PaginatedResult<Mechanic>> {
    const { page, limit, filters } = params;

    const rows = await this.db
      .select()
      .from(mechanicAvailability)
      .where(
        filters?.availability
          ? eq(mechanicAvailability.availability, filters.availability)
          : undefined,
      )
      .orderBy(
        asc(mechanicAvailability.availableSince),
        asc(mechanicAvailability.userId),
      );
    const profiles = await this.profilesOf(rows);

    const matching = rows.flatMap((row) => {
      const profile = profiles.get(row.userId);
      return profile && matchesFilters(profile, filters)
        ? [{ profile, row }]
        : [];
    });
    const total = matching.length;

    return {
      data: matching
        .slice((page - 1) * limit, page * limit)
        .map(({ profile, row }) => MechanicMapper.toDomain(profile, row)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Atomic claim: walks the AVAILABLE queue in FIFO order (oldest
  // availableSince first), skipping mechanics whose account is gone or who
  // lack the specialty, and tries a conditional UPDATE on each. The update
  // only matches while the row is still AVAILABLE, so of two concurrent
  // claims on the same mechanic exactly one wins; the other moves on to the
  // next candidate (or finds none).
  async claimIfAvailable(filter: ClaimFilter): Promise<Mechanic | null> {
    const queue = await this.db
      .select()
      .from(mechanicAvailability)
      .where(
        eq(mechanicAvailability.availability, MECHANIC_AVAILABILITY.Available),
      )
      .orderBy(
        asc(mechanicAvailability.availableSince),
        asc(mechanicAvailability.userId),
      );
    const profiles = await this.profilesOf(queue);

    for (const candidate of queue) {
      const profile = profiles.get(candidate.userId);
      if (!profile) continue;
      if (
        filter.specialty !== undefined &&
        !hasSpecialty(profile, filter.specialty)
      ) {
        continue;
      }

      const [claimed] = await this.db
        .update(mechanicAvailability)
        .set({
          availability: MECHANIC_AVAILABILITY.Allocated,
          currentServiceOrderId: filter.serviceOrderId,
        })
        .where(
          and(
            eq(mechanicAvailability.userId, candidate.userId),
            eq(
              mechanicAvailability.availability,
              MECHANIC_AVAILABILITY.Available,
            ),
          ),
        )
        .returning();
      if (claimed) return MechanicMapper.toDomain(profile, claimed);
    }

    return null;
  }

  // Atomic release: conditional update prevents releasing a mechanic no longer
  // allocated to the given order (release-vs-claim race).
  async releaseIfAllocated(
    mechanicId: string,
    serviceOrderId: string,
  ): Promise<Mechanic | null> {
    const profile = await this.profiles.findById(mechanicId, ROLE);
    if (!profile) return null;

    const [released] = await this.db
      .update(mechanicAvailability)
      .set({
        availability: MECHANIC_AVAILABILITY.Available,
        availableSince: new Date(),
        currentServiceOrderId: null,
      })
      .where(
        and(
          eq(mechanicAvailability.userId, mechanicId),
          eq(
            mechanicAvailability.availability,
            MECHANIC_AVAILABILITY.Allocated,
          ),
          eq(mechanicAvailability.currentServiceOrderId, serviceOrderId),
        ),
      )
      .returning();

    return released ? MechanicMapper.toDomain(profile, released) : null;
  }

  // Atomic deactivation: conditional update prevents deactivating a mechanic
  // claimed in between (deactivate-vs-claim race). When the update touches 0
  // rows, a follow-up read distinguishes "allocated" from "not found" so the
  // use case can map them to 409 and 404. The account is soft-deleted only
  // after the availability flip won.
  async deactivateIfNotAllocated(
    mechanicId: string,
  ): Promise<DeactivateResult> {
    const profile = await this.profiles.findById(mechanicId, ROLE);
    if (!profile) {
      return { status: 'not-found' };
    }

    const [deactivated] = await this.db
      .update(mechanicAvailability)
      .set({ availability: MECHANIC_AVAILABILITY.Inactive })
      .where(
        and(
          eq(mechanicAvailability.userId, mechanicId),
          ne(
            mechanicAvailability.availability,
            MECHANIC_AVAILABILITY.Allocated,
          ),
        ),
      )
      .returning();

    if (!deactivated) {
      return (await this.availabilityOf(mechanicId))
        ? { status: 'allocated' }
        : { status: 'not-found' };
    }

    await this.profiles.deactivate(mechanicId, ROLE);
    return { status: 'deactivated' };
  }

  private async writeProfile(
    mechanic: Mechanic,
    profile: ReturnType<typeof MechanicMapper.toPersistence>['profile'],
    options?: { onlyIfActive?: boolean },
  ): Promise<boolean> {
    try {
      return await this.profiles.saveProfile(
        mechanic.getUserId(),
        ROLE,
        profile,
        options,
      );
    } catch (error) {
      if (error instanceof DocumentAlreadyTakenError) {
        throw new DuplicateCpfException(mechanic.getCpf().getValue(), {
          cause: error,
        });
      }
      if (error instanceof EmailAlreadyTakenError) {
        throw new DuplicateEmailException(mechanic.getEmail().getValue(), {
          cause: error,
        });
      }
      throw error;
    }
  }

  private async availabilityOf(
    userId: string,
  ): Promise<AvailabilityRow | undefined> {
    const [row] = await this.db
      .select()
      .from(mechanicAvailability)
      .where(eq(mechanicAvailability.userId, userId))
      .limit(1);
    return row;
  }

  /** Active mechanic profiles for these rows, by user id. */
  private async profilesOf(
    rows: AvailabilityRow[],
  ): Promise<Map<string, UserProfileRecord>> {
    const profiles = await this.profiles.findByIds(
      rows.map((row) => row.userId),
      ROLE,
    );
    return new Map(profiles.map((profile) => [profile.userId, profile]));
  }
}

function hasSpecialty(
  profile: UserProfileRecord,
  specialty: Specialty,
): boolean {
  const specialties = profile.attributes.specialties;
  return Array.isArray(specialties) && specialties.includes(specialty);
}

function matchesFilters(
  profile: UserProfileRecord,
  filters: FindMechanicsFilters | undefined,
): boolean {
  if (
    filters?.name &&
    !profile.name.toLowerCase().includes(filters.name.toLowerCase())
  ) {
    return false;
  }
  if (filters?.specialty && !hasSpecialty(profile, filters.specialty)) {
    return false;
  }
  return true;
}
