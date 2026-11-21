import { ReportForm } from "./ReportForm";

export const metadata = { title: "Report this link", robots: { index: false } };

export default async function ReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ReportForm token={token} />;
}
