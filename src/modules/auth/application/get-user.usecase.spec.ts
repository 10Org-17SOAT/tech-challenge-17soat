import { UserNotFoundError } from '../domain/errors/user-errors';
import { User } from '../domain/user.entity';
import { UserRepository } from '../domain/user.repository';
import { GetUserUseCase } from './get-user.usecase';

class InMemoryUserRepository implements UserRepository {
  private readonly users = new Map<string, User>();

  findById(id: string): Promise<User | null> {
    return Promise.resolve(this.users.get(id) ?? null);
  }

  findByEmail(email: string): Promise<User | null> {
    return Promise.resolve(
      Array.from(this.users.values()).find(
        (user) => user.email === email.toLowerCase(),
      ) ?? null,
    );
  }

  findMany({ page, limit }: { page: number; limit: number }) {
    const items = Array.from(this.users.values()).slice(
      (page - 1) * limit,
      page * limit,
    );

    return Promise.resolve({ items, total: this.users.size });
  }

  save(user: User): Promise<void> {
    this.users.set(user.user_id, user);
    return Promise.resolve();
  }

  delete(id: string): Promise<void> {
    this.users.delete(id);
    return Promise.resolve();
  }
}

describe('GetUserUseCase', () => {
  let repository: InMemoryUserRepository;
  let useCase: GetUserUseCase;

  beforeEach(() => {
    repository = new InMemoryUserRepository();
    useCase = new GetUserUseCase(repository);
  });

  it('returns the user by id', async () => {
    const user = User.create({
      name: 'João Silva',
      email: 'joao@email.com',
      password_hash: 'hash12345',
      role_id: 1,
    });
    await repository.save(user);

    await expect(useCase.execute(user.user_id)).resolves.toBe(user);
  });

  it('throws when the user does not exist', async () => {
    await expect(useCase.execute('missing-id')).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
  });
});
