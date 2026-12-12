export const POLICY_PLACEHOLDER = "YOUR-BUCKET";

// The smallest set of permissions Drey needs; docs/iam-policy.md shows the same policy.
export function iamPolicy(storage: string = POLICY_PLACEHOLDER) {
  return {
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "Bucket",
        Effect: "Allow",
        Action: [
          "s3:ListBucket",
          "s3:ListBucketVersions",
          "s3:ListBucketMultipartUploads",
          "s3:GetBucketLocation",
          "s3:GetBucketCORS",
          "s3:PutBucketCORS",
          "s3:GetBucketVersioning",
          "s3:PutBucketVersioning",
          "s3:GetEncryptionConfiguration",
        ],
        Resource: `arn:aws:s3:::${storage}`,
      },
      {
        Sid: "Objects",
        Effect: "Allow",
        Action: [
          "s3:GetObject",
          "s3:GetObjectVersion",
          "s3:PutObject",
          "s3:DeleteObject",
          "s3:DeleteObjectVersion",
          "s3:AbortMultipartUpload",
          "s3:ListMultipartUploadParts",
          "s3:RestoreObject",
        ],
        Resource: `arn:aws:s3:::${storage}/*`,
      },
    ],
  };
}

export function iamPolicyText(storage?: string): string {
  return JSON.stringify(iamPolicy(storage?.trim() || POLICY_PLACEHOLDER), null, 2);
}

export const BEFORE_YOU_START = "/setup/before";
