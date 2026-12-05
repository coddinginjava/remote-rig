import { type Role } from "@/lib/domain/contracts";

export type AppRoute =
  | "/dashboard"
  | "/rigs"
  | "/sessions"
  | "/billing"
  | "/settings"
  | "/rig";

export interface NavItem {
  href: AppRoute;
  code: string;
  label: string;
  roles: readonly Role[];
}

export const APP_NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/dashboard",
    code: "01",
    label: "Dashboard",
    roles: [
      "customer_billing_admin",
      "rig_supervisor",
      "technician",
      "remote_expert",
      "platform_admin",
    ],
  },
  {
    href: "/rigs",
    code: "02",
    label: "Rigs",
    roles: [
      "customer_billing_admin",
      "rig_supervisor",
      "technician",
      "platform_admin",
    ],
  },
  {
    href: "/sessions",
    code: "03",
    label: "Sessions",
    roles: [
      "customer_billing_admin",
      "rig_supervisor",
      "technician",
      "remote_expert",
      "platform_admin",
    ],
  },
  {
    href: "/billing",
    code: "04",
    label: "Billing",
    roles: ["customer_billing_admin", "platform_admin"],
  },
  {
    href: "/settings",
    code: "05",
    label: "Settings",
    roles: ["customer_billing_admin", "rig_supervisor", "platform_admin"],
  },
  {
    href: "/rig",
    code: "06",
    label: "Rig HUD",
    roles: [
      "technician",
      "rig_supervisor",
      "customer_billing_admin",
      "platform_admin",
    ],
  },
];

export function canRoleAccessRoute(role: Role, route: AppRoute): boolean {
  const item = APP_NAV_ITEMS.find((nav) => nav.href === route);
  if (!item) return false;
  return item.roles.includes(role);
}

export function getNavItemsForRole(role: Role): NavItem[] {
  return APP_NAV_ITEMS.filter((item) => item.roles.includes(role));
}
