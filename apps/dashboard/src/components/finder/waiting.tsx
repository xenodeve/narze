import { SkeletonRows } from "@/components/skeleton";

export const Waiting = () => (
  <div role="status" aria-busy="true" aria-label="กำลังค้นหา">
    <SkeletonRows rows={3} />
  </div>
);
