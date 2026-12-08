import { Mechanic } from '../../domain/mechanic.entity';
import { MechanicAttributesSchema } from '../../domain/mechanic-attributes.schema';
import { Cpf } from '../../domain/value-objects/cpf.value-object';
import { Email } from '../../domain/value-objects/email.value-object';
import type { PhoneProps } from '../../domain/value-objects/phone.value-object';
import { Phone } from '../../domain/value-objects/phone.value-object';
import type { MechanicAvailability } from '../../domain/value-objects/mechanic-availability.enum';
import type {
  ProfileChanges,
  UserProfileRecord,
} from '../../../auth/public/user-profile-store';
import { mechanicAvailability } from '../persistence/mechanic.schema';

type AvailabilityRow = typeof mechanicAvailability.$inferSelect;

/**
 * A mechanic is two records: the profile auth keeps for the account, and the
 * availability row this module owns.
 */
export class MechanicMapper {
  static toPersistence(mechanic: Mechanic): {
    profile: ProfileChanges;
    availability: typeof mechanicAvailability.$inferInsert;
  } {
    const primitives = mechanic.toPrimitives();
    return {
      profile: {
        name: primitives.name,
        email: primitives.email,
        document: primitives.cpf,
        phone: primitives.phone,
        attributes: {
          specialties: primitives.specialties,
          hireDate: primitives.hireDate.toISOString(),
        },
        updatedAt: primitives.updatedAt,
      },
      availability: {
        userId: primitives.userId,
        availability: primitives.availability,
        availableSince: primitives.availableSince,
        currentServiceOrderId: primitives.currentServiceOrderId,
      },
    };
  }

  static toDomain(
    profile: UserProfileRecord,
    availability: AvailabilityRow,
  ): Mechanic {
    const attributes = MechanicAttributesSchema.parse(profile.attributes);
    if (profile.document === null) {
      throw new Error('Mechanic user is missing a document.');
    }
    return Mechanic.restore({
      id: profile.userId,
      userId: profile.userId,
      name: profile.name,
      cpf: new Cpf(profile.document),
      email: new Email(profile.email),
      phone: new Phone(profile.phone as PhoneProps),
      specialties: attributes.specialties,
      hireDate: attributes.hireDate,
      availability: availability.availability as MechanicAvailability,
      availableSince: availability.availableSince,
      currentServiceOrderId: availability.currentServiceOrderId,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
      deletedAt: profile.deletedAt,
    });
  }
}
