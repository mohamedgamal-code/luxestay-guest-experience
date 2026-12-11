"use client";

import { usePathname } from "next/navigation";

export default function AdminAwareFooter({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  if (pathname?.startsWith("/admin")) {
    return null;
  }
  return <div className="pb-20 md:pb-0">{children}</div>;
}
