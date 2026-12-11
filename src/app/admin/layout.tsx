import AdminSidebar from "@/components/admin/AdminSidebar";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      data-admin-shell="true"
      className="flex min-h-screen bg-surface text-on-surface"
    >
      <AdminSidebar />

      <div className="flex-1 min-w-0 md:ml-64">
        <div className="px-4 pt-24 pb-28 md:px-8 md:pt-28 md:pb-12">
          {children}
        </div>
      </div>
    </div>
  );
}