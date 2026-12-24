"use client";

import {
  Clock01Icon,
  Home01Icon,
  LibraryIcon,
  MusicNote01Icon,
  Search01Icon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Icon, type IconShape } from "@/components/icon";
import styles from "./main-nav.module.css";

type Section = "song" | "search" | "liked" | "history" | "settings";

/** The pages under each section, by path; `/`, `/rooms` and a server's own page are the song section. */
const SECTIONS: Array<[RegExp, Section]> = [
  [/^\/(settings|admin|guilds\/[^/]+\/settings)(\/|$)/, "settings"],
  [/^\/(search|artist|album|channel)(\/|$)/, "search"],
  [/^\/library(\/|$)/, "liked"],
  [/^\/sessions(\/|$)/, "history"],
];
const sectionOf = (pathname: string): Section => SECTIONS.find(([path]) => path.test(pathname))?.[1] ?? "song";

/** `page` on the link's own page, `true` on a page below it (an artist is under Search). */
export function useCurrent(section: Section, href: string): "page" | "true" | undefined {
  const pathname = usePathname();
  return pathname === href ? "page" : sectionOf(pathname) === section ? "true" : undefined;
}

const PAGES = [
  { section: "search", href: "/search", label: "ค้นหา", icon: Search01Icon },
  { section: "liked", href: "/library", label: "ที่ถูกใจ", icon: LibraryIcon },
  { section: "history", href: "/sessions", label: "ประวัติ", icon: Clock01Icon },
] as const;

interface Item {
  section: Section;
  href: string;
  label: string;
  icon: IconShape;
}

function NavLink({ section, href, label, icon, size }: Item & { size?: number }) {
  return (
    // Not prefetched: a menu on every page would load every main page's code with it (#140).
    <Link className={styles.link} href={href} title={label} prefetch={false} aria-current={useCurrent(section, href)}>
      <Icon icon={icon} size={size} />
      <span>{label}</span>
    </Link>
  );
}

/**
 * The left menu of a wide screen (#185): the four pages, the servers (`children`), then the account
 * (`foot`) and Settings, which stay in view however many servers there are.
 */
export function SideNav({ songHref, foot, children }: { songHref: string; foot: ReactNode; children: ReactNode }) {
  return (
    <nav aria-label="เมนูหลัก" className={styles.side}>
      <NavLink section="song" href={songHref} label="เพลง" icon={MusicNote01Icon} />
      {PAGES.map((page) => (
        <NavLink key={page.href} {...page} />
      ))}
      <div className={styles.servers}>{children}</div>
      {foot}
      <NavLink section="settings" href="/settings" label="ตั้งค่า" icon={Settings01Icon} />
    </nav>
  );
}

/** The bottom menu of a phone (#185). CSS shows this or the left menu, never both. */
export function BottomNav({ inert }: { inert: boolean }) {
  return (
    <nav aria-label="เมนูหลัก" className={styles.bottom} inert={inert}>
      <NavLink section="song" href="/" label="หน้าแรก" icon={Home01Icon} size={22} />
      {PAGES.map((page) => (
        <NavLink key={page.href} {...page} size={22} />
      ))}
    </nav>
  );
}
