import { Suspense } from "react";
import { SessionsPage } from "@/components/sessions";

export default function Sessions() {
  // Whose history is in the URL (useSearchParams needs a boundary).
  return (
    <Suspense>
      <SessionsPage />
    </Suspense>
  );
}
