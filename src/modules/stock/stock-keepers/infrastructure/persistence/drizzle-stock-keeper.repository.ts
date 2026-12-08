import { Inject, Injectable } from '@nestjs/common';
import { UserRole } from '../../../../auth/public/roles';
import {
  DocumentAlreadyTakenError,
  USER_PROFILE_STORE,
  type UserProfileRecord,
  type UserProfileStore,
} from '../../../../auth/public/user-profile-store';
import { StockKeeperCpfAlreadyExistsError } from '../../domain/errors/stock-keeper-cpf-already-exists.error';
import { StockKeeper } from '../../domain/stock-keeper.entity';
import type {
  ListStockKeepersFilter,
  PaginatedStockKeepers,
  StockKeeperRepository,
} from '../../domain/stock-keeper.repository';

const ROLE = UserRole.STOCK_KEEPER;

function toEntity(record: UserProfileRecord): StockKeeper {
  if (record.document === null || typeof record.phone !== 'string') {
    throw new Error('Stock keeper user is missing a document or phone.');
  }
  return StockKeeper.restore({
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
 * Stock keepers live in auth's users; this adapter reads and writes them only
 * through auth's published USER_PROFILE_STORE.
 */
@Injectable()
export class DrizzleStockKeeperRepository implements StockKeeperRepository {
  constructor(
    @Inject(USER_PROFILE_STORE) private readonly profiles: UserProfileStore,
  ) {}

  async findById(id: string): Promise<StockKeeper | null> {
    const record = await this.profiles.findById(id, ROLE);
    // An account whose profile was not filled in yet is not a stock keeper.
    return record && record.document !== null ? toEntity(record) : null;
  }

  async findByCpf(cpf: string): Promise<StockKeeper | null> {
    const record = await this.profiles.findByDocument(cpf, ROLE);
    return record ? toEntity(record) : null;
  }

  async findMany({
    page,
    limit,
    name,
  }: ListStockKeepersFilter): Promise<PaginatedStockKeepers> {
    const { items, total } = await this.profiles.list(
      ROLE,
      { name },
      { page, limit },
    );
    return { items: items.map(toEntity), total };
  }

  async save(stockKeeper: StockKeeper): Promise<void> {
    let found: boolean;
    try {
      found = stockKeeper.deletedAt
        ? await this.profiles.deactivate(stockKeeper.userId, ROLE)
        : await this.profiles.saveProfile(stockKeeper.userId, ROLE, {
            name: stockKeeper.name,
            document: stockKeeper.cpf,
            phone: stockKeeper.phone,
            updatedAt: stockKeeper.updatedAt,
          });
    } catch (error) {
      if (error instanceof DocumentAlreadyTakenError) {
        throw new StockKeeperCpfAlreadyExistsError(stockKeeper.cpf, {
          cause: error,
        });
      }
      throw error;
    }
    if (!found) {
      throw new Error('Stock keeper user does not exist or has another role.');
    }
  }
}
