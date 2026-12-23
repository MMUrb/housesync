import { redirect } from "next/navigation";
import { requireHouse } from "@/lib/data";
import { HomeLogoLink } from "@/components/HomeLogoLink";
import { InviteStep } from "@/components/house/InviteStep";

export const metadata = { title: "Invite your housemates" };
export const dynamic = "force-dynamic";

/**
 * The last step of set-up. Its own address, so a refresh or Back lands here
 * again rather than on a form that would make a second house. Only for an
 * admin still on their own; anyone else goes to the home screen.
 */
export default async function InvitePage() {
  const { user, house, members } = await requireHouse();
  if (house.created_by !== user.id || members.length > 1) redirect("/dashboard");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-6 py-8">
      <HomeLogoLink logoClassName="text-lg" />
      <div className="mt-6 flex-1">
        <InviteStep houseId={house.id} houseName={house.name} />
      </div>
    </main>
  );
}
