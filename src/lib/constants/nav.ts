/** The site's pages, in navigation order. Add a page here to put it in the header. */
export const NAV_ITEMS = [
    { href: "/", label: "Overview" },
    { href: "/payoff", label: "Pay it off" },
    { href: "/refix", label: "The refix" },
    { href: "/savings", label: "Spare money" },
    { href: "/household", label: "Household" },
    { href: "/report", label: "Full report" },
] as const;

export type NavItem = (typeof NAV_ITEMS)[number];

/** Whether `pathname` is the page at `href`, ignoring a trailing slash. */
export function isCurrentPage(href: string, pathname: string): boolean {
    const trim = (path: string) => path.replace(/\/+$/, "") || "/";
    return trim(href) === trim(pathname);
}
