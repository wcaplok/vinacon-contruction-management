import { MOBILE_TABS, ROLE_PRIORITY, SCREENS, type Role } from '@vinacon/shared';

export type MobileRole = Exclude<Role, 'ADMIN'>;
export type MobileTabItem = (typeof MOBILE_TABS)[MobileRole][number];

/**
 * Hợp các tab Mobile của mọi vai trò hiệu lực trong dự án theo thứ tự ROLE_PRIORITY,
 * bỏ mục trùng theo mã màn hình (docs/03-phan-quyen.md mục 5, GD-13).
 */
export function getMobileTabsForRoles(roles: readonly Role[]): MobileTabItem[] {
  const effectiveRoles = ROLE_PRIORITY.filter(
    (candidate): candidate is MobileRole => candidate !== 'ADMIN' && roles.includes(candidate),
  );
  return effectiveRoles
    .flatMap((role) => MOBILE_TABS[role])
    .filter((item, index, all) => all.findIndex((entry) => entry.screen === item.screen) === index);
}

export function resolveMobileTabRoute(
  screenCode: string,
  projectId: number,
  crewIds: readonly number[],
): string | null {
  const screen = SCREENS.find((candidate) => candidate.code === screenCode);
  if (!screen) return null;
  return screen.route
    .replace('[projectId]', String(projectId))
    .replace('[crewId]', String(crewIds[0] ?? ''));
}
