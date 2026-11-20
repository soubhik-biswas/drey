import { handle } from "@/server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ path: string[] }> };

async function run(req: Request, { params }: Params) {
  const { path } = await params;
  return handle(req, path);
}

export { run as GET, run as POST, run as PATCH, run as DELETE, run as PUT };
