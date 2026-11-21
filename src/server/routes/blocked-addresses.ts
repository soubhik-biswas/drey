import { route, str, type Ctx } from "../http";
import { requireOwner } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { listReports } from "@/lib/access-review";
import { blockAddress, blockReportSender, listBlocks, unblockAddress, unblockReportSender } from "@/lib/blocked-addresses";

const reportId = (ctx: Ctx) => Number(ctx.params.id);

route("GET", "/access/blocked", (ctx) => {
  requireOwner(ctx.principal);
  return { blocked: listBlocks() };
});

route("POST", "/access/blocked", (ctx) => {
  requireOwner(ctx.principal);
  const block = blockAddress({ address: str(ctx.body.address), note: ctx.body.note });
  logActivity(ctx.principal, "access.block", null, null, { address: block.address });
  return { block, blocked: listBlocks() };
});

route("DELETE", "/access/blocked/:id", (ctx) => {
  requireOwner(ctx.principal);
  const gone = unblockAddress(Number(ctx.params.id));
  logActivity(ctx.principal, "access.unblock", null, null, { address: gone.address });
  return { blocked: listBlocks() };
});

route("POST", "/access/reports/:id/block", (ctx) => {
  requireOwner(ctx.principal);
  const { block, dismissed, dismissedIds } = blockReportSender(reportId(ctx));
  logActivity(ctx.principal, "access.block", null, null, { report: reportId(ctx) });
  return { block, dismissed, dismissedIds, blocked: listBlocks(), reports: listReports(ctx.origin) };
});

route("POST", "/access/reports/:id/unblock", (ctx) => {
  requireOwner(ctx.principal);
  const { reopened } = unblockReportSender(reportId(ctx), ctx.body.reopen);
  logActivity(ctx.principal, "access.unblock", null, null, { report: reportId(ctx), reopened });
  return { reopened, blocked: listBlocks(), reports: listReports(ctx.origin) };
});
