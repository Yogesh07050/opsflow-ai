import {
  Activity,
  BarChart3,
  Building2,
  CheckSquare,
  ClipboardList,
  FileText,
  LayoutDashboard,
  Plug,
  Receipt,
  Scale,
  ShoppingCart,
  Store,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

import type { Permission } from "@/types/api";

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Exact match for the root route. */
  end?: boolean;
  /** Hidden when the current role lacks this permission. */
  permission?: Permission;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

/** Every entry is a real screen; items the role cannot use are hidden, never shown as dead links. */
export const NAV_SECTIONS: NavSection[] = [
  {
    items: [{ label: "Dashboard", to: "/", icon: LayoutDashboard, end: true }],
  },
  {
    title: "Operations",
    items: [
      { label: "Requests", to: "/requests", icon: ClipboardList, permission: "requests:view_own" },
      { label: "Approvals", to: "/approvals", icon: CheckSquare },
      { label: "Documents", to: "/documents", icon: FileText },
      { label: "Workflows", to: "/workflows", icon: Workflow, permission: "workflows:view" },
    ],
  },
  {
    title: "Registers",
    items: [
      { label: "Purchases", to: "/purchases", icon: ShoppingCart },
      { label: "Expenses", to: "/expenses", icon: Receipt },
      { label: "Vendors", to: "/vendors", icon: Store, permission: "vendors:view" },
    ],
  },
  {
    title: "Insight",
    items: [
      { label: "Analytics", to: "/analytics", icon: BarChart3 },
      { label: "Activity", to: "/activity", icon: Activity },
    ],
  },
  {
    title: "Organization",
    items: [
      { label: "Settings", to: "/settings/organization", icon: Building2, permission: "organization:view" },
      { label: "Members", to: "/settings/members", icon: Users, permission: "members:view" },
      { label: "Policies", to: "/settings/policies", icon: Scale },
      { label: "Integrations", to: "/settings/integrations", icon: Plug, permission: "integrations:manage" },
    ],
  },
];
