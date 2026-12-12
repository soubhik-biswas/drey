# The smallest IAM policy Drey needs

Create an IAM user (or role) for Drey and attach this policy. Replace `YOUR-BUCKET` with the bucket name.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "Bucket",
      "Effect": "Allow",
      "Action": [
        "s3:ListBucket",
        "s3:ListBucketVersions",
        "s3:ListBucketMultipartUploads",
        "s3:GetBucketLocation",
        "s3:GetBucketCORS",
        "s3:PutBucketCORS",
        "s3:GetBucketVersioning",
        "s3:PutBucketVersioning",
        "s3:GetEncryptionConfiguration"
      ],
      "Resource": "arn:aws:s3:::YOUR-BUCKET"
    },
    {
      "Sid": "Objects",
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:GetObjectVersion",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:DeleteObjectVersion",
        "s3:AbortMultipartUpload",
        "s3:ListMultipartUploadParts",
        "s3:RestoreObject"
      ],
      "Resource": "arn:aws:s3:::YOUR-BUCKET/*"
    }
  ]
}
```

What each optional permission is for:

| Permission | Used for | Without it |
| --- | --- | --- |
| `s3:PutBucketCORS` | The "Set it for me" button in setup | Paste the CORS rule in the S3 console yourself |
| `s3:PutBucketVersioning` | The "Turn on" button for "Keep deleted files" (Amazon calls it versioning) | Turn versioning on in the S3 console |
| `s3:ListBucketVersions`, `s3:GetObjectVersion`, `s3:DeleteObjectVersion` | Recently deleted: list, restore and delete forever | Deleted files can't be listed or restored from Drey |
| `s3:RestoreObject` | Restoring Glacier and Deep Archive files | Restore them in the S3 console |
| `s3:GetEncryptionConfiguration` | Showing the encryption check in setup | The check shows a warning |
| `s3:GetLifecycleConfiguration`, `s3:PutLifecycleConfiguration` (bucket) | Folder rules ("Set a rule for this folder") that move files to Glacier or Deep Archive after a number of days. Drey only adds or removes its own rules, whose IDs start with `drey-folder-`, and keeps every other rule as it is | Folder rules can't be set; move files by hand from their menu |
| `s3:GetBucketObjectLockConfiguration` (bucket), `s3:GetObjectRetention`, `s3:PutObjectRetention` | Locking a file or a whole folder until a date | Locking isn't offered |

## The CORS rule

Files go straight between the browser and S3, so the bucket must accept requests from Drey's address. Setup adds this rule for you, or paste it under the bucket's Permissions → Cross-origin resource sharing:

```json
[
  {
    "AllowedOrigins": ["https://drive.example.com"],
    "AllowedMethods": ["GET", "PUT", "POST", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

`ExposeHeaders: ETag` matters: large uploads go up in parts, and the browser needs each part's ETag to finish the upload.

## Recommended lifecycle rules

- **Abort incomplete multipart uploads after 7 days.** Drey cleans up uploads it started, but a rule catches anything left behind.
- **Expire noncurrent versions after 30 days** (or however long you want Recently deleted to keep things). Without it, deleted files keep costing storage forever.
