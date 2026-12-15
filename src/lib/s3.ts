import { S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { decrypt } from "./crypto";

export type BucketRow = {
  id: number;
  name: string;
  region: string;
  auth: "key" | "role";
  access_key_id: string | null;
  secret_enc: string | null;
  created_at: number;
  reachable: number;
  last_error: string | null;
  versioning: string | null;
  cors_ok: number | null;
  encryption: string | null;
  scan_state: string;
  scan_listed: number;
  scan_total: number | null;
  scan_current: string | null;
  scan_started_at: number | null;
  scan_finished_at: number | null;
  scan_error: string | null;
  scan_generation: number;
  scan_every_min: number | null;
  last_error_at: number | null;
  last_error_code: string | null;
  last_good_scan_at: number | null;
  scan_added: number | null;
  scan_removed: number | null;
  last_rebuild_at: number | null;
  endpoint: string | null;
};

export type BucketConnection = Pick<BucketRow, "name" | "region" | "auth" | "access_key_id" | "endpoint"> & { secret: string | null };

export interface S3Port {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  send(command: any): Promise<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  presign(command: any, expiresIn: number): Promise<string>;
}

type Factory = (conn: BucketConnection) => S3Port;

const clients = new Map<string, S3Client>();

const realFactory: Factory = (conn) => {
  const cacheKey = [conn.name, conn.region, conn.endpoint, conn.auth, conn.access_key_id, conn.secret].join("|");
  let client = clients.get(cacheKey);
  if (!client) {
    client = new S3Client({
      region: conn.region,
      endpoint: conn.endpoint ?? undefined,
      credentials:
        conn.auth === "key" && conn.access_key_id && conn.secret
          ? { accessKeyId: conn.access_key_id, secretAccessKey: conn.secret }
          : undefined,
      // Browsers can't add the SDK's default checksum headers to presigned uploads.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    clients.set(cacheKey, client);
  }
  const c = client;
  // R2 hands back a version id on every write, then refuses any request that names one, so it is never sent there.
  const plain = <T>(command: T): T => {
    const input = (command as { input?: { VersionId?: string } }).input;
    if (conn.endpoint && input?.VersionId !== undefined) input.VersionId = undefined;
    return command;
  };
  return {
    send: (command) => c.send(plain(command)),
    presign: (command, expiresIn) => getSignedUrl(c, plain(command), { expiresIn }),
  };
};

let factory: Factory = realFactory;

export function setS3Factory(f: Factory | null) {
  factory = f ?? realFactory;
}

export function connectionOf(bucket: BucketRow): BucketConnection {
  return {
    name: bucket.name,
    region: bucket.region,
    auth: bucket.auth,
    access_key_id: bucket.access_key_id,
    endpoint: bucket.endpoint,
    secret: bucket.secret_enc ? decrypt(bucket.secret_enc) : null,
  };
}

type RequestListener = (region: string, op: string) => void;
let onRequest: RequestListener | null = null;

export function onS3Request(fn: RequestListener | null) {
  onRequest = fn;
}

function heard(region: string, command: { constructor: { name: string } }) {
  try {
    onRequest?.(region, command.constructor.name.replace(/Command$/, ""));
  } catch {}
}

export function s3(conn: BucketConnection | BucketRow): S3Port {
  const c = "secret_enc" in conn ? connectionOf(conn) : conn;
  const port = factory(c);
  if (!onRequest) return port;
  return {
    send: (command) => (heard(c.region, command), port.send(command)),
    presign: (command, expiresIn) => (heard(c.region, command), port.presign(command, expiresIn)),
  };
}

export function s3ErrorMessage(err: unknown): string {
  const e = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  switch (e?.name) {
    case "NoSuchBucket":
      return "There's no storage with that name in this region.";
    case "InvalidAccessKeyId":
      return "Your storage doesn't recognise this sign-in ID.";
    case "SignatureDoesNotMatch":
      return "The sign-in secret is wrong.";
    case "AccessDenied":
      return "Your storage refused the request. Check what Drey's sign-in is allowed to do.";
    case "PermanentRedirect":
    case "AuthorizationHeaderMalformed":
      return "This storage is in a different region.";
    case "CredentialsProviderError":
      return "No instance role was found on this machine.";
  }
  if (e?.$metadata?.httpStatusCode === 403) return "Your storage refused the request. Check what Drey's sign-in is allowed to do.";
  if (e?.$metadata?.httpStatusCode === 301) return "This storage is in a different region.";
  return e?.message || "Your storage couldn't be reached.";
}
