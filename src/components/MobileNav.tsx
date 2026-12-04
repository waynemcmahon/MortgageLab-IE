import { Menu } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import { isCurrentPage, NAV_ITEMS } from "@/lib/constants/nav";
import { SITE } from "@/lib/constants/site";
import { cn } from "@/lib/utils/cn";
import { getPath } from "@/lib/utils/path";

export function MobileNav({ pathname }: { pathname: string }) {
    const [open, setOpen] = useState(false);

    return (
        <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label="Open menu"
                >
                    <Menu className="h-4 w-4" />
                </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-64">
                <SheetHeader>
                    <SheetTitle>{SITE.name}</SheetTitle>
                    <SheetDescription className="sr-only">
                        Pages
                    </SheetDescription>
                </SheetHeader>
                <nav aria-label="Pages" className="px-2">
                    <ul className="space-y-1">
                        {NAV_ITEMS.map((item) => {
                            const current = isCurrentPage(item.href, pathname);
                            return (
                                <li key={item.href}>
                                    <a
                                        href={getPath(item.href)}
                                        aria-current={
                                            current ? "page" : undefined
                                        }
                                        className={cn(
                                            "block rounded-md px-3 py-2 text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring",
                                            current &&
                                                "bg-accent font-medium text-foreground",
                                        )}
                                    >
                                        {item.label}
                                    </a>
                                </li>
                            );
                        })}
                    </ul>
                </nav>
            </SheetContent>
        </Sheet>
    );
}
