"use client";

import { browserChoice, useBrowserChoice } from "./browser-choice";

/** How the phone's player looks (#198). `sheet`, the artwork with the Queue pulled up over it, is the default. */
export const PHONE_MODES = ["sheet", "remote", "split", "timeline", "search"] as const;
export type PhoneMode = (typeof PHONE_MODES)[number];

const choice = browserChoice<PhoneMode>("narze.phoneMode", PHONE_MODES);

export const readPhoneMode = choice.read;
export const setPhoneMode = choice.write;
export const usePhoneMode = (): PhoneMode => useBrowserChoice(choice);
