import { NavLink } from "react-router";

import { Brand } from "@/components/common/brand";
import { RoleBadge } from "@/components/common/role-badge";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

import { NAV_SECTIONS } from "./nav-config";

interface SidebarNavProps {
  onNavigate?: () => void;
}

export function SidebarNav({ onNavigate }: SidebarNavProps) {
  const { hasPermission, organization, role } = useAuth();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center border-b px-5">
        <Brand />
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Main navigation">
        {NAV_SECTIONS.map((section, index) => {
          const items = section.items.filter((item) => !item.permission || hasPermission(item.permission));
          if (items.length === 0) return null;
          return (
            <div key={section.title ?? index}>
              {section.title ? (
                <div className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {section.title}
                </div>
              ) : null}
              <ul className="space-y-1">
                {items.map(({ label, to, icon: Icon, end }) => (
                  <li key={to}>
                    <NavLink
                      to={to}
                      end={end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "group flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                          isActive
                            ? "bg-sidebar-accent text-sidebar-accent-foreground"
                            : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                        )
                      }
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      {label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>

      {organization && role ? (
        <div className="border-t px-5 py-4">
          <div className="truncate text-sm font-medium text-foreground">{organization.name}</div>
          <div className="mt-1.5 flex items-center gap-2">
            <RoleBadge role={role} />
            <span className="truncate text-xs text-muted-foreground">{organization.slug}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
