import { Customer } from '../../domain/customer.entity';
import { PersonType } from '../../domain/value-objects/person-type.enum';
import { Document } from '../../domain/value-objects/document.value-object';
import { Email } from '../../domain/value-objects/email.value-object';
import { Phone } from '../../domain/value-objects/phone.value-object';
import { Address } from '../../domain/value-objects/address.value-object';
import type { UserProfileRecord } from '../../../../auth/public/user-profile-store';
import { CustomerMapper } from './customer.mapper';

const makePfCustomer = (): Customer =>
  Customer.create({
    userId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    personType: PersonType.CPF,
    document: new Document('11144477735'),
    name: 'John Doe',
    email: new Email('john.doe@example.com'),
    phone: new Phone({
      countryCode: '55',
      areaCode: '11',
      number: '912345678',
    }),
    address: new Address({
      street: 'Avenida Paulista',
      number: '1000',
      neighborhood: 'Bela Vista',
      city: 'Sao Paulo',
      state: 'SP',
      zipCode: '01310100',
    }),
  });

describe('CustomerMapper', () => {
  it('maps an entity to the complete profile it stores', () => {
    const customer = makePfCustomer();

    const row = CustomerMapper.toPersistence(customer);

    expect(row.document).toBe('11144477735');
    expect(row.name).toBe('John Doe');
    expect(row.email).toBe('john.doe@example.com');
    expect(row.phone).toEqual({
      countryCode: '55',
      areaCode: '11',
      number: '912345678',
    });
    expect(row.attributes).toEqual({
      personType: PersonType.CPF,
      corporateName: null,
      tradeName: null,
      address: expect.objectContaining({
        street: 'Avenida Paulista',
        number: '1000',
        city: 'Sao Paulo',
        state: 'SP',
        zipCode: '01310100',
      }) as unknown,
    });
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('restores a PJ entity from a profile record', () => {
    const now = new Date();
    const row: UserProfileRecord = {
      userId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      name: 'Acme LTDA',
      email: 'contato@acme.com.br',
      document: '11444777000161',
      phone: { countryCode: '55', areaCode: '11', number: '33334444' },
      attributes: {
        personType: 'CNPJ',
        corporateName: 'Acme LTDA',
        tradeName: 'Acme',
        address: {
          street: 'Rua da Consolacao',
          number: '200',
          complement: null,
          neighborhood: 'Centro',
          city: 'Sao Paulo',
          state: 'SP',
          zipCode: '01302000',
        },
      },
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    const customer = CustomerMapper.toDomain(row);

    expect(customer.getId()).toBe(row.userId);
    expect(customer.getPersonType()).toBe(PersonType.CNPJ);
    expect(customer.getDocument().getValue()).toBe('11444777000161');
    expect(customer.getDocument().getType()).toBe(PersonType.CNPJ);
    expect(customer.getName()).toBeNull();
    expect(customer.getCorporateName()).toBe('Acme LTDA');
    expect(customer.getEmail().getValue()).toBe('contato@acme.com.br');
    expect(customer.getPhone().getAreaCode()).toBe('11');
    expect(customer.getAddress().getZipCode()).toBe('01302000');
    expect(customer.getCreatedAt()).toBe(now);
    expect(customer.getDeletedAt()).toBeNull();
  });

  it('round-trips entity -> row -> entity preserving identity and data', () => {
    const original = makePfCustomer();
    const persistence = CustomerMapper.toPersistence(original);
    const primitives = original.toPrimitives();

    const restored = CustomerMapper.toDomain({
      userId: original.getUserId(),
      name: primitives.name ?? '',
      email: primitives.email,
      document: primitives.document,
      phone: primitives.phone,
      attributes: persistence.attributes,
      createdAt: primitives.createdAt,
      updatedAt: persistence.updatedAt,
      deletedAt: null,
    });

    expect(restored.equals(original)).toBe(true);
    expect(restored.toPrimitives()).toEqual(original.toPrimitives());
  });

  it('restores the deletion timestamp from the record', () => {
    const customer = makePfCustomer();
    const row = CustomerMapper.toPersistence(customer);
    const primitives = customer.toPrimitives();
    const deletedAt = new Date();

    const restored = CustomerMapper.toDomain({
      userId: customer.getUserId(),
      name: primitives.name ?? '',
      email: primitives.email,
      document: primitives.document,
      phone: primitives.phone,
      attributes: row.attributes,
      createdAt: primitives.createdAt,
      updatedAt: deletedAt,
      deletedAt,
    });

    expect(restored.getDeletedAt()).toBe(deletedAt);
  });

  it('fails fast when the user has no document yet', () => {
    const original = makePfCustomer();
    const persistence = CustomerMapper.toPersistence(original);
    const primitives = original.toPrimitives();

    expect(() =>
      CustomerMapper.toDomain({
        userId: original.getUserId(),
        name: primitives.name ?? '',
        email: primitives.email,
        document: null,
        phone: primitives.phone,
        attributes: persistence.attributes,
        createdAt: primitives.createdAt,
        updatedAt: persistence.updatedAt,
        deletedAt: null,
      }),
    ).toThrow('Customer user is missing a document or phone.');
  });
});
