"use client";

import { browserChoice, useBrowserChoice } from "./browser-choice";

/** Whether the song page of a wide screen hides its Queue (#189). One choice for this browser, kept across reloads. */
const choice = browserChoice("narze.queueHidden", ["0", "1"]);

export const setQueueHidden = (next: boolean): void => choice.write(next ? "1" : "0");
export const useQueueHidden = (): boolean => useBrowserChoice(choice) === "1";
