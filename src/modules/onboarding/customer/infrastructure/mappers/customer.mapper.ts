import type { UserProfileRecord } from '../../../../auth/public/user-profile-store';
import { CustomerAttributesSchema } from '../../domain/customer-attributes.schema';
import { Customer } from '../../domain/customer.entity';
import { PersonType } from '../../domain/value-objects/person-type.enum';
import { Document } from '../../domain/value-objects/document.value-object';
import { Email } from '../../domain/value-objects/email.value-object';
import {
  Phone,
  type PhoneProps,
} from '../../domain/value-objects/phone.value-object';
import { Address } from '../../domain/value-objects/address.value-object';
import type { AddressProps } from '../../domain/value-objects/address.value-object';

/**
 * What a customer writes through auth's profile store. The account id and
 * the deletion flag travel separately: the first picks the account, the second
 * is a different store operation.
 */
export type CustomerProfile = {
  name: string;
  email: string;
  document: string;
  phone: PhoneProps;
  attributes: Record<string, unknown>;
  updatedAt: Date;
};

/**
 * Stateless mapper between the Customer aggregate and its profile record.
 *
 * Layering: infrastructure -> domain only (no application imports).
 * HTTP response mapping lives in the presentation layer.
 */
export class CustomerMapper {
  /** Entity -> the profile fields auth stores for it. */
  static toPersistence(customer: Customer): CustomerProfile {
    const primitives = customer.toPrimitives();

    return {
      name:
        primitives.name ??
        primitives.tradeName ??
        primitives.corporateName ??
        '',
      email: primitives.email,
      document: primitives.document,
      phone: primitives.phone,
      attributes: {
        personType: primitives.personType,
        corporateName: primitives.corporateName,
        tradeName: primitives.tradeName,
        address: primitives.address,
      },
      updatedAt: primitives.updatedAt,
    };
  }

  /**
   * Profile record -> entity. Rebuilds Value Objects through their constructors,
   * which re-validates the data: corrupted rows fail fast at read time instead
   * of propagating invalid state through the domain.
   */
  static toDomain(row: UserProfileRecord): Customer {
    const attributes = CustomerAttributesSchema.parse(row.attributes);
    if (row.document === null || row.phone === null) {
      throw new Error('Customer user is missing a document or phone.');
    }
    return Customer.restore({
      id: row.userId,
      userId: row.userId,
      personType: attributes.personType as PersonType,
      document: new Document(row.document),
      name: attributes.personType === 'CPF' ? row.name : null,
      corporateName: attributes.corporateName ?? null,
      tradeName: attributes.tradeName ?? null,
      email: new Email(row.email),
      phone: new Phone(row.phone as PhoneProps),
      address: new Address(attributes.address as AddressProps),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    });
  }
}
