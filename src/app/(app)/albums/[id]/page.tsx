import { notFound } from "next/navigation";
import { AlbumPage } from "@/components/albums/AlbumPage";

export const metadata = { title: "Album" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) notFound();
  return <AlbumPage id={n} />;
}
