import { ResetForm } from "./reset-form";

export default async function ResetPasswordPage({
	searchParams,
}: {
	searchParams: Promise<{ token?: string | string[]; error?: string | string[] }>;
}) {
	const { token, error } = await searchParams;
	return <ResetForm token={typeof token === "string" ? token : null} expired={Boolean(error)} />;
}
