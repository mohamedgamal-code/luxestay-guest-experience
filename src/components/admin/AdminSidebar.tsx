"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  BedDouble,
  CalendarRange,
  CalendarCheck,
  BarChart3,
  Globe,
  Settings,
  ShieldCheck,
  Rocket,
  Tag,
  Sparkles,
  Inbox,
  Users,
} from "lucide-react";

const adminLinks = [
  { href: "/admin/setup", label: "Setup Wizard", icon: Rocket },
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/calendar", label: "Calendar", icon: CalendarRange },
  { href: "/admin/housekeeping", label: "Housekeeping", icon: Sparkles },
  { href: "/admin/guests", label: "Guests & VIP", icon: Users },
  { href: "/admin/pricing", label: "Pricing & Promos", icon: Tag },
  { href: "/admin/inquiries", label: "Inquiries", icon: Inbox },
  { href: "/admin/reports", label: "Reports", icon: BarChart3 },
  { href: "/admin/channels", label: "Channels & OTA", icon: Globe },
  { href: "/admin/rooms", label: "Suites & Rooms", icon: BedDouble },
  { href: "/admin/bookings", label: "Bookings", icon: CalendarCheck },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

export default function AdminSidebar() {
  const pathname = usePathname();

  return (
    <aside className="fixed left-0 top-20 h-[calc(100vh-5rem)] w-64 bg-surface-container-lowest border-r border-outline-variant hidden md:flex flex-col p-4 z-30">
      {/* Control Panel Header */}
      <div className="mb-5 px-3.5 py-3 bg-surface-container-low rounded-md border border-outline-variant shrink-0">
        <div className="flex items-center gap-2 text-secondary mb-1">
          <ShieldCheck size={15} />
          <span className="font-label text-[10px] uppercase tracking-widest">
            Operations PMS
          </span>
        </div>
        <p className="font-body text-body-sm text-on-surface-variant">
          Property &amp; suite management
        </p>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
        {adminLinks.map((link) => {
          const Icon = link.icon;
          const isActive =
            pathname === link.href || pathname.startsWith(`${link.href}/`);

          return (
            <Link
              key={link.href}
              href={link.href}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-md font-body text-label-lg transition-colors duration-150 group ${
                isActive
                  ? "bg-primary text-on-primary"
                  : "text-on-surface-variant hover:bg-surface-container-low hover:text-primary"
              }`}
            >
              <Icon
                size={18}
                strokeWidth={1.8}
                className={
                  isActive
                    ? "text-inverse-primary"
                    : "text-outline group-hover:text-secondary"
                }
              />
              <span>{link.label}</span>
              {isActive && (
                <div className="ml-auto w-1.5 h-1.5 rounded-full bg-secondary" />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Status Footer */}
      <div className="mt-auto border-t border-outline-variant pt-3 px-3 shrink-0">
        <div className="flex items-center gap-2.5 py-1">
          <div className="w-2 h-2 rounded-full bg-emerald-600" />
          <span className="font-label text-[10px] text-on-surface-variant uppercase tracking-wider">
            142 East Pender · Online
          </span>
        </div>
      </div>
    </aside>
  );
}