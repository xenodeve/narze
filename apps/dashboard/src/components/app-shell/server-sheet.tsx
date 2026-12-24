import { RoomList } from "@/components/room-list";
import { Sheet } from "@/components/sheet";

/** The servers to change to, on a phone. In the app shell, as two names open it and it outlives both. */
export function ServerSheet({
  open,
  onClose,
  ...list
}: Parameters<typeof RoomList>[0] & { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="เปลี่ยนเซิร์ฟเวอร์" onClose={onClose}>
      <RoomList {...list} />
    </Sheet>
  );
}
