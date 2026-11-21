import { route } from "../http";
import { requireOwner, requireUser } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { CURRENCIES, getCurrency, setCurrency } from "@/lib/currency";

const listed = CURRENCIES.map(([code, name]) => ({ code, name }));

route("GET", "/currency", (ctx) => {
  requireUser(ctx.principal);
  return { currency: getCurrency(), currencies: listed };
});

route("PATCH", "/currency", (ctx) => {
  requireOwner(ctx.principal);
  const currency = setCurrency(ctx.body);
  logActivity(ctx.principal, "currency.update", null, null, { code: currency.code, rate: currency.rate });
  return { currency, currencies: listed };
});
