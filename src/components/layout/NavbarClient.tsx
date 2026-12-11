/** @format */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  LogOut,
  User,
  Map,
  ShieldCheck,
  LayoutDashboard,
  BedDouble,
  Home,
  CalendarRange,
  Layers,
} from "lucide-react";
import { signOutAction } from "@/app/(auth)/login/actions";
import { useStayCart } from "@/components/cart/StayCartContext";

interface NavbarUser {
  email: string | null;
  avatarUrl: string | null;
}

interface NavbarClientProps {
  user: NavbarUser | null;
  isAdmin: boolean;
  hotelName?: string;
  brandSubtitle?: string;
}

export default function NavbarClient({
  user,
  isAdmin,
  hotelName = "Pender & Silk",
  brandSubtitle = "East Pender · Vancouver",
}: NavbarClientProps) {
  const pathname = usePathname();
  const isAdminRoute = pathname.startsWith("/admin");
  const { items: cartItems, openDrawer: openCartDrawer } = useStayCart();

  return (
    <>
      {/* =======================
          DESKTOP TOP HEADER (Stitch Editorial Shell)
      ======================== */}
      <header className="fixed top-0 z-40 w-full bg-surface/95 backdrop-blur-md border-b border-outline-variant h-20 flex items-center transition-colors duration-150">
        <div className="w-full max-w-7xl mx-auto px-4 md:px-8 flex items-center justify-between gap-6">
          {/* --- BRAND WORDMARK --- */}
          <Link
            href="/"
            className="flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm group"
          >
            <span className="font-headline text-headline-md tracking-tight text-primary leading-none">
              {hotelName}
            </span>
            {(isAdminRoute || brandSubtitle.trim().length > 0) && (
              <span className="font-label text-[10px] uppercase tracking-[0.18em] text-secondary mt-1">
                {isAdminRoute ? "Operations PMS" : brandSubtitle}
              </span>
            )}
          </Link>

          {/* --- PRIMARY NAVIGATION --- */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-8"
          >
            <NavLink
              href="/rooms"
              label="Suites"
              isActive={pathname === "/rooms" || pathname.startsWith("/rooms/")}
            />
            <NavLink
              href="/#amenities"
              label="Amenities"
              isActive={false}
            />
            <NavLink
              href="/guide"
              label="Chinatown"
              isActive={pathname === "/guide"}
            />
            <NavLink
              href="/manage-booking"
              label="Manage Booking"
              isActive={pathname === "/manage-booking"}
            />
          </nav>

          {/* --- RIGHT ACTIONS --- */}
          <div className="flex items-center gap-3 md:gap-4">
            {!isAdminRoute && cartItems.length > 0 && (
              <button
                type="button"
                onClick={openCartDrawer}
                className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary px-3.5 py-2 font-label text-label-sm uppercase text-primary transition-colors"
                aria-label={`Open Stay Cart (${cartItems.length} suites)`}
              >
                <Layers className="h-3.5 w-3.5 text-secondary" />
                <span className="hidden sm:inline">Stay Cart</span>
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-primary text-on-primary px-1.5 text-[10px]">
                  {cartItems.length}
                </span>
              </button>
            )}

            {isAdmin ? (
              <Link
                href={isAdminRoute ? "/rooms" : "/admin/dashboard"}
                className="hidden md:inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-2.5 font-body text-label-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <LayoutDashboard className="h-4 w-4 text-inverse-primary" />
                <span>{isAdminRoute ? "View Storefront" : "Dashboard"}</span>
              </Link>
            ) : (
              <Link
                href="/rooms"
                className="hidden sm:inline-flex items-center justify-center rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-2.5 font-body text-label-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                Reserve a Stay
              </Link>
            )}

            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Account menu"
                    className="flex items-center gap-2 outline-none group rounded-full focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    <div className="relative">
                      <Avatar className="h-10 w-10 border border-outline-variant group-hover:border-primary transition-colors">
                        <AvatarImage src={user.avatarUrl ?? undefined} />
                        <AvatarFallback className="bg-primary text-on-primary font-headline text-sm">
                          {user.email?.charAt(0).toUpperCase() || "G"}
                        </AvatarFallback>
                      </Avatar>
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-surface ${
                          isAdmin ? "bg-secondary" : "bg-emerald-600"
                        }`}
                      />
                    </div>
                  </button>
                </DropdownMenuTrigger>

                <DropdownMenuContent
                  align="end"
                  className="w-64 mt-3 p-2 rounded-md shadow-lg border border-outline-variant bg-surface-container-lowest"
                >
                  <div className="px-3 py-3 mb-2 bg-surface-container-low rounded-sm border border-outline-variant/60">
                    <div className="flex items-center gap-1.5 mb-1">
                      <ShieldCheck size={13} className="text-secondary" />
                      <p className="font-label text-[10px] text-secondary uppercase tracking-wider">
                        {isAdmin ? "Administrator" : "Registered Guest"}
                      </p>
                    </div>
                    <p className="text-sm font-medium text-on-surface truncate">
                      {user.email}
                    </p>
                  </div>

                  {isAdmin && (
                    <DropdownMenuItem
                      asChild
                      className="py-2.5 px-3 rounded-sm cursor-pointer gap-2.5 text-primary font-medium focus:bg-surface-container-low focus:text-primary mb-1"
                    >
                      <Link
                        href="/admin/dashboard"
                        className="flex items-center w-full"
                      >
                        <LayoutDashboard size={16} className="text-secondary" />
                        Admin Dashboard
                      </Link>
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuItem
                    asChild
                    className="py-2.5 px-3 rounded-sm cursor-pointer gap-2.5 text-on-surface-variant hover:text-on-surface focus:bg-surface-container-low mb-1"
                  >
                    <Link
                      href="/profile"
                      className="flex items-center w-full"
                    >
                      <User size={16} /> My Stays &amp; Profile
                    </Link>
                  </DropdownMenuItem>

                  <form action={signOutAction} className="w-full">
                    <button type="submit" className="w-full text-left">
                      <DropdownMenuItem className="py-2.5 px-3 rounded-sm cursor-pointer gap-2.5 font-medium text-error focus:text-error focus:bg-error-container/50 w-full">
                        <LogOut size={16} /> Sign Out
                      </DropdownMenuItem>
                    </button>
                  </form>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary text-on-surface px-5 py-2 font-body text-label-lg transition-colors duration-150"
              >
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* =======================
          MOBILE BOTTOM NAV
      ======================== */}
      <div className="md:hidden fixed bottom-0 left-0 z-40 w-full pb-safe">
        <div className="bg-surface/95 backdrop-blur-md border-t border-outline-variant px-4 h-[4.75rem] flex items-center justify-between">
          <MobileNavLink
            href="/"
            icon={<Home size={20} />}
            label="Home"
            isActive={pathname === "/"}
          />
          <MobileNavLink
            href="/rooms"
            icon={<BedDouble size={20} />}
            label="Suites"
            isActive={pathname === "/rooms" || pathname.startsWith("/rooms/")}
          />
          <MobileNavLink
            href={isAdmin ? "/admin/dashboard" : "/guide"}
            icon={
              isAdmin ? <LayoutDashboard size={20} /> : <Map size={20} />
            }
            label={isAdmin ? "Admin" : "Chinatown"}
            isActive={
              isAdmin ? pathname.startsWith("/admin") : pathname === "/guide"
            }
          />
          {isAdmin && (
            <MobileNavLink
              href="/admin/calendar"
              icon={<CalendarRange size={20} />}
              label="Calendar"
              isActive={pathname === "/admin/calendar"}
            />
          )}
          <MobileNavLink
            href={user ? "/profile" : "/login"}
            icon={<User size={20} />}
            label={user ? "Profile" : "Sign In"}
            isActive={pathname === "/profile" || pathname === "/login"}
          />
        </div>
      </div>
    </>
  );
}

function NavLink({
  href,
  label,
  isActive,
}: {
  href: string;
  label: string;
  isActive: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={isActive ? "page" : undefined}
      className={`font-body text-label-lg transition-colors duration-150 pb-1 ${
        isActive
          ? "text-primary border-b-2 border-secondary"
          : "text-on-surface-variant hover:text-primary border-b-2 border-transparent"
      }`}
    >
      {label}
    </Link>
  );
}

function MobileNavLink({
  href,
  icon,
  label,
  isActive,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex flex-col items-center gap-1 px-2 py-1 transition-colors ${
        isActive
          ? "text-primary"
          : "text-on-surface-variant hover:text-primary"
      }`}
    >
      <div className={isActive ? "text-secondary" : ""}>{icon}</div>
      <span className="font-label text-[10px] uppercase tracking-wider">
        {label}
      </span>
    </Link>
  );
}
