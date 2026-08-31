"use client";

import { Toaster } from "@attendai/ui/components/sonner";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

import { ThemeProvider } from "./theme-provider";

export default function Providers({ children }: { children: React.ReactNode }) {
	const [queryClient] = useState(
		() =>
			new QueryClient({
				defaultOptions: {
					queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true },
					mutations: { retry: 0 },
				},
			}),
	);
	return (
		<ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
			<QueryClientProvider client={queryClient}>
				{children}
				<Toaster position="bottom-right" closeButton />
			</QueryClientProvider>
		</ThemeProvider>
	);
}
