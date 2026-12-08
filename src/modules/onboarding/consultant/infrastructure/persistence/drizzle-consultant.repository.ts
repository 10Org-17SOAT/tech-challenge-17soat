import { Inject, Injectable } from '@nestjs/common';
import { UserRole } from '../../../../auth/public/roles';
import {
  DocumentAlreadyTakenError,
  USER_PROFILE_STORE,
  type UserProfileRecord,
  type UserProfileStore,
} from '../../../../auth/public/user-profile-store';
import { ConsultantCpfAlreadyExistsError } from '../../domain/errors/consultant-cpf-already-exists.error';
import { Consultant } from '../../domain/consultant.entity';
import type {
  ListConsultantsFilter,
  PaginatedConsultants,
  ConsultantRepository,
} from '../../domain/consultant.repository';

const ROLE = UserRole.CONSULTANT;

function toEntity(record: UserProfileRecord): Consultant {
  if (record.document === null || typeof record.phone !== 'string') {
    throw new Error('Consultant user is missing a document or phone.');
  }
  return Consultant.restore({
    id: record.userId,
    userId: record.userId,
    name: record.name,
    cpf: record.document,
    phone: record.phone,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    deletedAt: record.deletedAt,
  });
}

/**
 * Consultants live in auth's users; this adapter reads and writes them only
 * through auth's published USER_PROFILE_STORE.
 */
@Injectable()
export class DrizzleConsultantRepository implements ConsultantRepository {
  constructor(
    @Inject(USER_PROFILE_STORE) private readonly profiles: UserProfileStore,
  ) {}

  async findById(id: string): Promise<Consultant | null> {
    const record = await this.profiles.findById(id, ROLE);
    // An account whose profile was not filled in yet is not a consultant.
    return record && record.document !== null ? toEntity(record) : null;
  }

  async findByCpf(cpf: string): Promise<Consultant | null> {
    const record = await this.profiles.findByDocument(cpf, ROLE);
    return record ? toEntity(record) : null;
  }

  async findMany({
    page,
    limit,
    name,
  }: ListConsultantsFilter): Promise<PaginatedConsultants> {
    const { items, total } = await this.profiles.list(
      ROLE,
      { name },
      { page, limit },
    );
    return { items: items.map(toEntity), total };
  }

  async save(consultant: Consultant): Promise<void> {
    let found: boolean;
    try {
      found = consultant.deletedAt
        ? await this.profiles.deactivate(consultant.userId, ROLE)
        : await this.profiles.saveProfile(consultant.userId, ROLE, {
            name: consultant.name,
            document: consultant.cpf,
            phone: consultant.phone,
            updatedAt: consultant.updatedAt,
          });
    } catch (error) {
      if (error instanceof DocumentAlreadyTakenError) {
        throw new ConsultantCpfAlreadyExistsError(consultant.cpf, {
          cause: error,
        });
      }
      throw error;
    }
    if (!found) {
      throw new Error('Consultant user does not exist or has another role.');
    }
  }
}
