"use client";

import { useQuery } from "convex/react";
import { ShieldAlertIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/EmptyState";
import { ListSkeleton } from "@/components/ListSkeleton";
import { PageHeader } from "@/components/PageHeader";
import { AdminFailures } from "@/components/admin/AdminFailures";
import { AdminListings } from "@/components/admin/AdminListings";
import { AdminLoans } from "@/components/admin/AdminLoans";
import { AdminUsers } from "@/components/admin/AdminUsers";

/**
 * The role check here only avoids rendering a page that would error; every
 * admin query/mutation re-checks the role in Convex.
 */
export function AdminPanel() {
  const me = useQuery(api.users.me);

  if (me === undefined) return <ListSkeleton rows={2} label="Loading" />;
  if (me?.role !== "admin") {
    return (
      <EmptyState
        icon={<ShieldAlertIcon />}
        title="Admins only"
        description="You don't have access to this page."
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Admin"
        description="Moderate listings, review loans, manage Trusted Lenders and check automations."
      />
      <Tabs defaultValue="listings">
        <TabsList className="mb-4">
          <TabsTrigger value="listings">Listings</TabsTrigger>
          <TabsTrigger value="loans">Loans</TabsTrigger>
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="failures">Automation failures</TabsTrigger>
        </TabsList>
        <TabsContent value="listings">
          <AdminListings />
        </TabsContent>
        <TabsContent value="loans">
          <AdminLoans />
        </TabsContent>
        <TabsContent value="users">
          <AdminUsers />
        </TabsContent>
        <TabsContent value="failures">
          <AdminFailures />
        </TabsContent>
      </Tabs>
    </>
  );
}
