"use client";

import dynamic from "next/dynamic";
import { inPlace } from "@/components/part";

/** Home for its own page and for a phone's page of a server: one file for both, where each had a copy (#209). */
export const Home = inPlace(dynamic(() => import("@/components/home").then((m) => m.Home)));
