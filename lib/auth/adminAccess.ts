export const ADMIN_ONLY_ROUTE_PREFIXES = [
  // Cafe / shared
  "/admin",
  "/smart-import",
  "/daily-sales",
  "/products",
  "/customers",
  "/inventory",
  "/invoices",
  // B2B
  "/b2b/products",
  "/b2b/customers",
  "/b2b/reports",
  "/b2b/expenses",
  "/b2b/users",
  "/b2b/store",
  "/b2b/smart-import",
  "/b2b/support",
  "/b2b/broadcasts",
  // B2C
  "/b2c/customers",
  "/b2c/products",
  "/b2c/money",
] as const;

export function isAdminOnlyPath(pathname?: string | null): boolean {
  if (!pathname) return false;
  const cleanPath = pathname.split("?")[0].split("#")[0];
  return ADMIN_ONLY_ROUTE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(prefix + "/")
  );
}
