import { getRoleLabel, UserRole } from './role.enum';

describe('getRoleLabel', () => {
  it.each([
    [UserRole.ADMIN, 'admin'],
    [UserRole.STOCK_KEEPER, 'stock_keeper'],
    [UserRole.MECHANIC, 'mechanic'],
    [UserRole.CUSTOMER, 'customer'],
    [UserRole.CONSULTANT, 'consultant'],
  ])('maps role %i to "%s"', (roleId, label) => {
    expect(getRoleLabel(roleId)).toBe(label);
  });

  it('returns "unknown" for a role id that does not exist', () => {
    expect(getRoleLabel(999)).toBe('unknown');
  });
});
