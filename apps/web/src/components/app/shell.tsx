"use client";

import { canOpenPage, ROLE_LABELS } from "@attendai/shared/permissions";
import { Button } from "@attendai/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@attendai/ui/components/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@attendai/ui/components/popover";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@attendai/ui/components/sheet";
import { cn } from "@attendai/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	BarChart3,
	Bell,
	CalendarDays,
	Check,
	ChevronsUpDown,
	ClipboardList,
	LayoutGrid,
	LogOut,
	Menu,
	MonitorSmartphone,
	Plus,
	Settings,
	SquareUserRound,
	Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";
import { toast } from "sonner";

import { BrandMark } from "@/components/brand";
import { api, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { relativeTime } from "@/lib/format";

import { useOrg } from "./org-context";

type NavItem = { href: string; label: string; icon: typeof LayoutGrid; match?: (path: string) => boolean };

const NAV: NavItem[] = [
	{ href: "/app", label: "Dashboard", icon: LayoutGrid, match: (p) => p === "/app" },
	{ href: "/app/sessions", label: "Sessions", icon: CalendarDays },
	{ href: "/app/students", label: "Students", icon: SquareUserRound },
	{ href: "/app/groups", label: "Groups", icon: Users },
	{ href: "/app/attendance", label: "Attendance", icon: ClipboardList },
	{ href: "/app/reports", label: "Reports", icon: BarChart3 },
	{ href: "/app/devices", label: "Devices", icon: MonitorSmartphone },
	{ href: "/app/settings", label: "Settings", icon: Settings },
];

export type Membership = { organizationId: string; name: string; role: string };

export function AppShell({
	memberships,
	reviewCount,
	children,
}: {
	memberships: Membership[];
	reviewCount: number;
	children: React.ReactNode;
}) {
	const [open, setOpen] = useState(false);
	return (
		<div className="min-h-svh lg:grid lg:grid-cols-[15.5rem_1fr]">
			<div data-brand-sidebar className="no-print bg-sidebar hidden border-r lg:block">
				<aside className="sticky top-0 flex h-svh flex-col">
					<SidebarContents memberships={memberships} reviewCount={reviewCount} />
				</aside>
			</div>
			<div className="flex min-w-0 flex-col">
				<header className="no-print bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 backdrop-blur-sm sm:px-5 lg:hidden">
					<Sheet open={open} onOpenChange={setOpen}>
						<SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Open navigation" />}>
							<Menu />
						</SheetTrigger>
						<SheetContent data-brand-sidebar side="left" className="bg-sidebar w-72 p-0">
							<SheetTitle className="sr-only">Navigation</SheetTitle>
							<SidebarContents
								memberships={memberships}
								reviewCount={reviewCount}
								onNavigate={() => setOpen(false)}
							/>
						</SheetContent>
					</Sheet>
					<Link href="/app" className="flex min-w-0 items-center gap-2 font-semibold tracking-[-0.02em]">
						<OrgBrand surface="page" />
					</Link>
					<div className="ml-auto flex items-center gap-1">
						<NotificationsButton />
					</div>
				</header>
				<main
					id="main"
					className="mx-auto w-full max-w-[84rem] flex-1 px-4 pt-6 pb-16 sm:px-6 lg:px-10 lg:pt-8"
				>
					{children}
				</main>
			</div>
		</div>
	);
}

function SidebarContents({
	memberships,
	reviewCount,
	onNavigate,
}: {
	memberships: Membership[];
	reviewCount: number;
	onNavigate?: () => void;
}) {
	const pathname = usePathname();
	const { role } = useOrg();
	// Only pages this role can open are listed; the rest are hidden, not greyed out.
	const nav = NAV.filter((item) => canOpenPage(role, item.href));
	return (
		<div className="flex h-full flex-col">
			<div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3">
				<Link
					href="/app"
					onClick={onNavigate}
					className="flex min-w-0 items-center gap-2 font-semibold tracking-[-0.02em]"
				>
					<OrgBrand surface="sidebar" />
				</Link>
				<div className="hidden lg:block">
					<NotificationsButton />
				</div>
			</div>
			<div className="px-3 pb-2">
				<OrganisationSwitcher memberships={memberships} />
			</div>
			<nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-2">
				<ul className="space-y-0.5">
					{nav.map((item) => {
						const active = item.match ? item.match(pathname) : pathname.startsWith(item.href);
						const Icon = item.icon;
						return (
							<li key={item.href}>
								<Link
									href={item.href as never}
									onClick={onNavigate}
									aria-current={active ? "page" : undefined}
									className={cn(
										"text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-ring relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[0.9rem] transition-colors outline-none focus-visible:ring-2",
										active && "bg-sidebar-accent text-sidebar-foreground font-medium",
									)}
								>
									{active ? (
										<span
											aria-hidden
											className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-[var(--brand-accent,var(--primary))]"
										/>
									) : null}
									<Icon
										className={cn("size-4", active ? "text-primary" : "text-muted-foreground")}
										aria-hidden
									/>
									{item.label}
									{item.href === "/app/attendance" && reviewCount > 0 ? (
										<span className="bg-late-soft text-late tabular ml-auto rounded-[5px] px-1.5 text-xs font-medium">
											{reviewCount}
											<span className="sr-only"> to review</span>
										</span>
									) : null}
								</Link>
							</li>
						);
					})}
				</ul>
			</nav>
			<div className="space-y-2 border-t p-3">
				<Link
					href="/kiosk"
					className="border-border-strong bg-surface hover:bg-muted focus-visible:ring-ring flex h-9 items-center gap-2.5 rounded-md border px-2.5 text-sm outline-none focus-visible:ring-2"
				>
					<MonitorSmartphone className="text-primary size-4" aria-hidden />
					Open attendance kiosk
				</Link>
				<UserMenu />
				<PoweredBy />
			</div>
		</div>
	);
}

/**
 * The organisation's logo and name. AttendAI's own mark is only used when the organisation hasn't
 * set a logo or an app name.
 */
function OrgBrand({ surface }: { surface: "sidebar" | "page" }) {
	const org = useOrg();
	const brand = org.brand;
	const name = brand?.appName ?? null;
	const onDark = surface === "sidebar" ? brand?.sidebarDark : false;
	const img = (src: string, className: string) => (
		// biome-ignore lint/performance/noImgElement: small data URL logo from the organisation theme
		<img
			src={src}
			alt={name ? "" : org.organizationName}
			className={cn("h-8 w-auto max-w-40 object-contain", className)}
		/>
	);
	let logo: React.ReactNode = null;
	if (brand?.logo || brand?.logoDark) {
		const either = (brand.logo ?? brand.logoDark) as string;
		if (onDark === true) logo = img((brand.logoDark ?? brand.logo) as string, "");
		else if (onDark === false) logo = img(either, "");
		else if (brand.logo && brand.logoDark) {
			logo = (
				<>
					{img(brand.logo, "dark:hidden")}
					{img(brand.logoDark, "hidden dark:block")}
				</>
			);
		} else logo = img(either, "");
	}
	if (!logo && !name) {
		return (
			<>
				<BrandMark className="size-6" />
				AttendAI
			</>
		);
	}
	return (
		<>
			{logo}
			{name ? <span className="truncate">{name}</span> : null}
		</>
	);
}

function PoweredBy() {
	const brand = useOrg().brand;
	if (!brand?.logo && !brand?.logoDark && !brand?.appName) return null;
	return <p className="text-muted-foreground px-1.5 text-[0.7rem]">Powered by AttendAI</p>;
}

function OrganisationSwitcher({ memberships }: { memberships: Membership[] }) {
	const org = useOrg();
	const router = useRouter();
	const queryClient = useQueryClient();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<button
						type="button"
						className="bg-surface hover:bg-muted focus-visible:ring-ring flex w-full items-center gap-2 rounded-md border px-2.5 py-2 text-left outline-none focus-visible:ring-2"
					/>
				}
			>
				<span className="min-w-0 flex-1">
					<span className="block truncate text-sm font-medium">{org.organizationName}</span>
					<span className="text-muted-foreground block text-xs">{ROLE_LABELS[org.role]}</span>
				</span>
				<ChevronsUpDown className="text-muted-foreground size-4" aria-hidden />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="w-64">
				<DropdownMenuGroup>
					<DropdownMenuLabel>Organisations</DropdownMenuLabel>
					{memberships.map((m) => (
						<DropdownMenuItem
							key={m.organizationId}
							onClick={async () => {
								if (m.organizationId === org.organizationId) return;
								const result = await authClient.organization.setActive({ organizationId: m.organizationId });
								if (result.error) {
									toast.error(result.error.message ?? "Could not switch organisation.");
									return;
								}
								// Some cached queries are not keyed by organisation, so nothing from the old one may linger.
								queryClient.clear();
								const { clearLocalData } = await import("@/lib/local-db");
								await clearLocalData().catch(() => undefined);
								router.push("/app");
								router.refresh();
							}}
						>
							<span className="flex-1 truncate">{m.name}</span>
							{m.organizationId === org.organizationId ? <Check className="text-primary size-4" /> : null}
						</DropdownMenuItem>
					))}
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={() => router.push("/onboarding?new=1")}>
					<Plus className="size-4" />
					New organisation
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function UserMenu() {
	const org = useOrg();
	const router = useRouter();
	const queryClient = useQueryClient();
	const { theme, setTheme } = useTheme();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<button
						type="button"
						className="hover:bg-sidebar-accent focus-visible:ring-ring flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left outline-none focus-visible:ring-2"
					/>
				}
			>
				<span className="bg-primary-soft text-primary grid size-8 shrink-0 place-items-center rounded-md text-xs font-semibold">
					{initials(org.userName)}
				</span>
				<span className="min-w-0 flex-1">
					<span className="block truncate text-sm font-medium">{org.userName}</span>
					<span className="text-muted-foreground block truncate text-xs">{org.userEmail}</span>
				</span>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" side="top" className="w-60">
				<DropdownMenuItem onClick={() => router.push("/app/settings/profile")}>
					Profile and account
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					<DropdownMenuLabel>Theme</DropdownMenuLabel>
					<DropdownMenuRadioGroup
						value={theme ?? "system"}
						onValueChange={(value) => {
							setTheme(value);
							void api("/me/preferences", { method: "PATCH", json: { theme: value } }).catch(() => undefined);
						}}
					>
						<DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
						<DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
						<DropdownMenuRadioItem value="system">Match system</DropdownMenuRadioItem>
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					onClick={async () => {
						await authClient.signOut();
						queryClient.clear();
						const { clearLocalData } = await import("@/lib/local-db");
						await clearLocalData().catch(() => undefined);
						router.push("/sign-in");
						router.refresh();
					}}
				>
					<LogOut className="size-4" />
					Sign out
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

type NotificationRow = {
	id: string;
	title: string;
	body: string | null;
	href: string | null;
	readAt: string | null;
	createdAt: string;
};

function NotificationsButton() {
	const queryClient = useQueryClient();
	const router = useRouter();
	const { data } = useQuery({
		queryKey: ["notifications"],
		queryFn: () => api<NotificationRow[]>("/notifications"),
		refetchInterval: 60_000,
	});
	const markRead = useMutation({
		mutationFn: (ids?: string[]) => api("/notifications/read", { method: "POST", json: { ids } }),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
		onError: (error) => toast.error(errorMessage(error)),
	});
	const unread = data?.filter((n) => !n.readAt).length ?? 0;
	return (
		<Popover>
			<PopoverTrigger
				render={
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
						className="relative"
					/>
				}
			>
				<Bell />
				{unread > 0 ? (
					<span
						aria-hidden
						className="bg-now ring-background absolute top-1.5 right-1.5 size-2 rounded-full ring-2"
					/>
				) : null}
			</PopoverTrigger>
			<PopoverContent align="end" className="w-80 p-0">
				<div className="flex items-center justify-between border-b px-3 py-2.5">
					<p className="text-sm font-medium">Notifications</p>
					{unread > 0 ? (
						<Button variant="ghost" size="xs" onClick={() => markRead.mutate(undefined)}>
							Mark all read
						</Button>
					) : null}
				</div>
				<ul className="max-h-96 overflow-y-auto">
					{data && data.length === 0 ? (
						<li className="text-muted-foreground px-3 py-6 text-center text-sm">Nothing new.</li>
					) : null}
					{data?.map((n) => (
						<li key={n.id} className="border-b last:border-b-0">
							<button
								type="button"
								className="hover:bg-muted focus-visible:bg-muted flex w-full gap-2.5 px-3 py-2.5 text-left outline-none"
								onClick={() => {
									markRead.mutate([n.id]);
									if (n.href) router.push(n.href as never);
								}}
							>
								<span
									aria-hidden
									className={cn(
										"mt-1.5 size-2 shrink-0 rounded-full",
										n.readAt ? "bg-transparent" : "bg-primary",
									)}
								/>
								<span className="min-w-0 space-y-0.5">
									<span className="block text-sm leading-snug font-medium">{n.title}</span>
									{n.body ? <span className="text-muted-foreground block text-xs">{n.body}</span> : null}
									<span className="text-muted-foreground block text-xs">{relativeTime(n.createdAt)}</span>
								</span>
							</button>
						</li>
					))}
				</ul>
			</PopoverContent>
		</Popover>
	);
}

function initials(name: string) {
	return name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase())
		.join("");
}
