"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/lib/session";
import { useWide } from "@/lib/use-wide";
import { RoomsView } from "./wide";

/** The address of all rooms (#199). A phone has no such layout: Home lists its servers. */
export function RoomsPage() {
  const session = useSession();
  const wide = useWide();
  const router = useRouter();
  const signedIn = session.status === "signed-in";
  useEffect(() => {
    if (signedIn && !wide) router.replace("/");
  }, [signedIn, wide, router]);
  return signedIn && wide ? <RoomsView userId={session.userId} /> : null;
}
