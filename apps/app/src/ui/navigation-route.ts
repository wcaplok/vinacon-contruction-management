export function matchesNavigationRoute(pathname: string, route: string, relatedRoutes: readonly string[] = []): boolean {
  return [route, ...relatedRoutes].some((candidate) => pathname === candidate || pathname.startsWith(`${candidate}/`));
}
