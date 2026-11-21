import { SharedAlbumView } from "@/components/albums/SharedAlbumView";

export const metadata = { title: "Shared album", robots: { index: false } };

export default async function SharedAlbumPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SharedAlbumView token={token} />;
}
