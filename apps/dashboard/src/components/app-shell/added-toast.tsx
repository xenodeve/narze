"use client";

import { useEffect } from "react";
import { Toast } from "@/components/toast";
import { clearAdded, forgetAdded, useAdded } from "@/lib/add-song";

/** How adding a song went (#190), with its undo (#191). In the app shell, so it outlives the page that asked. */
export function AddedToast({ top }: { top: boolean }) {
  const said = useAdded();
  useEffect(() => forgetAdded, []);
  return (
    <Toast
      message={said && { ...said, action: said.undo && { label: "เลิกทำ", run: said.undo } }}
      onDone={clearAdded}
      top={top}
    />
  );
}
