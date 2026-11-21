import { route } from "../http";
import { requireOwner } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { badRequest } from "@/lib/errors";
import { cancelScheduled, publicRun, runUpdateNow, scheduleUpdate, updateState } from "@/lib/updater";

route("GET", "/about/update", (ctx) => {
  requireOwner(ctx.principal);
  return updateState();
});

route("POST", "/about/update", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const when = ctx.body.when;
  if (when !== "now" && when !== "tonight") throw badRequest("Choose to update now or tonight.");
  if (when === "now") {
    const run = runUpdateNow(owner.id);
    logActivity(ctx.principal, "drey.update", null, null, { when });
    return { ...updateState(), started: publicRun(run) };
  }
  const run = scheduleUpdate(owner.id);
  logActivity(ctx.principal, "drey.update-schedule", null, null, { at: run.run_at });
  return updateState();
});

route("DELETE", "/about/update/schedule", (ctx) => {
  requireOwner(ctx.principal);
  if (cancelScheduled()) logActivity(ctx.principal, "drey.update-cancel", null, null);
  return updateState();
});
