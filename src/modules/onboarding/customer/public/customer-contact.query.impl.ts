import { Inject, Injectable } from '@nestjs/common';
import { UserRole } from '../../../auth/public/roles';
import {
  USER_PROFILE_STORE,
  type UserProfileStore,
} from '../../../auth/public/user-profile-store';
import { CustomerAttributesSchema } from '../domain/customer-attributes.schema';
import type {
  CustomerContact,
  CustomerContactQuery,
} from './customer-contact.query';

/**
 * Reads the profile record directly instead of going through
 * CustomerRepository: this is a projection, not the aggregate. Rebuilding a
 * `Customer` — with its Document, Phone and Address value objects — only to
 * read two fields off it would fail on legacy rows the entity no longer
 * accepts, for no gain.
 */
@Injectable()
export class DrizzleCustomerContactQuery implements CustomerContactQuery {
  constructor(
    @Inject(USER_PROFILE_STORE) private readonly profiles: UserProfileStore,
  ) {}

  async findById(id: string): Promise<CustomerContact | null> {
    const record = await this.profiles.findById(id, UserRole.CUSTOMER);
    if (!record) return null;

    const attributes = CustomerAttributesSchema.parse(record.attributes);
    return {
      id: record.userId,
      name: attributes.tradeName ?? attributes.corporateName ?? record.name,
      email: record.email,
    };
  }

  async findIdByUserId(userId: string): Promise<string | null> {
    const record = await this.profiles.findById(userId, UserRole.CUSTOMER);
    return record?.userId ?? null;
  }
}
