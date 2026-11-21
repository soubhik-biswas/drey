import { route } from "../http";
import { requireOwner } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { exemptPerson, removeExemption } from "@/lib/two-step-exempt";
import { policyView } from "./two-step";

route("POST", "/settings/two-step/exempt", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const { person, changed } = exemptPerson(ctx.body.userId);
  if (changed) logActivity(ctx.principal, "two-step.exempt", null, null, { person: person.email });
  return policyView(owner);
});

route("DELETE", "/settings/two-step/exempt/:id", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const { person, changed } = removeExemption(ctx.params.id);
  if (changed) logActivity(ctx.principal, "two-step.exempt-end", null, null, { person: person.email });
  return policyView(owner);
});
