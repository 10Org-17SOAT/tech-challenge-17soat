import { Inject, Injectable } from '@nestjs/common';
import { UserRole } from '../../../../auth/public/roles';
import {
  DocumentAlreadyTakenError,
  EmailAlreadyTakenError,
  USER_PROFILE_STORE,
  type UserProfileStore,
} from '../../../../auth/public/user-profile-store';
import { Customer } from '../../domain/customer.entity';
import {
  type CustomerRepository,
  type FindAllParams,
  type PaginatedResult,
} from '../../domain/repository/customer.repository';
import {
  DuplicateDocumentException,
  DuplicateEmailException,
} from '../../domain/exceptions/customer.exceptions';
import { CustomerMapper } from '../mappers/customer.mapper';

const ROLE = UserRole.CUSTOMER;

/**
 * Customers live in auth's users; this adapter reads and writes them only
 * through auth's published USER_PROFILE_STORE.
 */
@Injectable()
export class DrizzleCustomerRepository implements CustomerRepository {
  constructor(
    @Inject(USER_PROFILE_STORE) private readonly profiles: UserProfileStore,
  ) {}

  async save(customer: Customer): Promise<Customer> {
    const profile = CustomerMapper.toPersistence(customer);

    let found: boolean;
    try {
      found = customer.getDeletedAt()
        ? await this.profiles.deactivate(customer.getUserId(), ROLE)
        : await this.profiles.saveProfile(customer.getUserId(), ROLE, profile);
    } catch (error) {
      if (error instanceof DocumentAlreadyTakenError) {
        throw new DuplicateDocumentException(profile.document, {
          cause: error,
        });
      }
      if (error instanceof EmailAlreadyTakenError) {
        throw new DuplicateEmailException(profile.email, { cause: error });
      }
      throw error;
    }
    if (!found) {
      throw new Error('Customer user does not exist or has another role.');
    }

    return customer;
  }

  async findById(id: string): Promise<Customer | null> {
    const record = await this.profiles.findById(id, ROLE);
    // An account whose profile was not filled in yet is not a customer.
    return record && record.document !== null
      ? CustomerMapper.toDomain(record)
      : null;
  }

  async findByDocument(document: string): Promise<Customer | null> {
    const record = await this.profiles.findByDocument(document, ROLE);
    return record ? CustomerMapper.toDomain(record) : null;
  }

  async findAll(params: FindAllParams): Promise<PaginatedResult<Customer>> {
    const { page, limit, filters } = params;

    // `name` matches the account name, which CustomerMapper keeps equal to the
    // display name: the individual's name, or the company's trade name.
    const { items, total } = await this.profiles.list(
      ROLE,
      {
        name: filters?.name,
        document: filters?.document,
        email: filters?.email,
        attributesContaining: filters?.personType
          ? { personType: filters.personType }
          : undefined,
      },
      { page, limit },
    );

    return {
      data: items.map((record) => CustomerMapper.toDomain(record)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async delete(id: string): Promise<void> {
    await this.profiles.deactivate(id, ROLE);
  }
}
