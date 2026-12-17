export enum UserRole {
  ADMIN = 1,
  STOCK_KEEPER = 2,
  MECHANIC = 3,
  CUSTOMER = 4,
  CONSULTANT = 5,
}

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.ADMIN]: 'admin',
  [UserRole.STOCK_KEEPER]: 'stock_keeper',
  [UserRole.MECHANIC]: 'mechanic',
  [UserRole.CUSTOMER]: 'customer',
  [UserRole.CONSULTANT]: 'consultant',
};

export function getRoleLabel(roleId: number): string {
  const labels: Partial<Record<number, string>> = USER_ROLE_LABELS;
  return labels[roleId] ?? 'unknown';
}
