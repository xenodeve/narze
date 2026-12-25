import { AdminGuildDetail } from "@/components/admin/guilds";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminGuildDetail id={id} />;
}
