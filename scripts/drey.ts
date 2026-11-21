import { getDb, closeDb } from "../src/lib/db";
import { createResetLink, getOwner, getUserByEmail } from "../src/lib/auth";
import { publicUrl } from "../src/lib/config";
import { listBuckets, getBucketByName } from "../src/lib/buckets";
import { startScan } from "../src/lib/indexer";
import { isEnabled, removeTwoStep } from "../src/lib/two-step";

const [command, ...args] = process.argv.slice(2);

async function main() {
  getDb();
  switch (command) {
    case "reset-password": {
      const user = args[0] ? getUserByEmail(args[0].toLowerCase()) : getOwner();
      if (!user) throw new Error(args[0] ? `No account for ${args[0]}.` : "There's no owner yet. Open Drey in a browser to finish setup.");
      const token = createResetLink(user.id);
      console.log(`Reset link for ${user.email} (works once, for 7 days):\n${publicUrl()}/reset/${token}`);
      break;
    }
    case "two-step-off": {
      const user = args[0] ? getUserByEmail(args[0].toLowerCase()) : getOwner();
      if (!user) throw new Error(args[0] ? `No account for ${args[0]}.` : "There's no owner yet. Open Drey in a browser to finish setup.");
      if (!isEnabled(user.id)) {
        console.log(`Two-step sign-in is already off for ${user.email}.`);
        break;
      }
      removeTwoStep(user.id);
      console.log(`Two-step sign-in is off for ${user.email}. Their recovery codes no longer work. Turn it back on from My account.`);
      break;
    }
    case "rebuild-index": {
      const buckets = args[0] ? [getBucketByName(args[0])] : listBuckets();
      for (const b of buckets) {
        console.log(`Rebuilding the index for ${b.name}…`);
        await startScan(b.id, { rebuild: true });
        const row = getBucketByName(b.name);
        console.log(row.scan_state === "done" ? `Done: ${row.scan_listed} objects.` : `Stopped: ${row.scan_error}`);
      }
      break;
    }
    case "buckets": {
      for (const b of listBuckets()) console.log(`${b.name}\t${b.region}\t${b.scan_state}\t${b.scan_listed} objects`);
      break;
    }
    default:
      console.log(`Usage:
  npm run drey -- reset-password [email]   Print a one-time reset link (owner when no email given)
  npm run drey -- two-step-off [email]     Turn off two-step sign-in for someone who lost their phone (owner when no email given)
  npm run drey -- rebuild-index [bucket]   Re-read every object in a bucket (all buckets when none given)
  npm run drey -- buckets                  List connected buckets`);
  }
}

main()
  .catch((err) => {
    console.error((err as Error).message);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
