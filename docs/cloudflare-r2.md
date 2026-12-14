# Cloudflare R2

Drey works with an Amazon S3 bucket or a Cloudflare R2 bucket. R2 costs less to keep files in, and sending files out is free.

## What is different on R2

R2 has fewer storage features than Amazon S3, so these parts of Drey are off for an R2 bucket:

| Feature | Amazon S3 | Cloudflare R2 |
| --- | --- | --- |
| Recently deleted, Undo after delete, earlier versions | Yes, with versioning on | No. A deleted file is gone for good, so Drey asks before big deletions |
| Archive and Deep freeze, folder rules, bringing files back | Yes | No. Every file stays ready to open |
| Locking files until a date | Yes, on buckets made with locking on | No |
| Uploads, previews, sharing, search, albums, tags, Smart Organise | Yes | Yes |

## Connect a new R2 bucket

1. In the Cloudflare dashboard, open R2 and create a bucket. Names are lowercase letters, numbers and hyphens.
2. Open the bucket, then Settings. Copy the address under **S3 API**. It looks like `https://<account id>.r2.cloudflarestorage.com/<bucket>`.
3. Back on the R2 page, choose **Manage API tokens**, then **Create API token**. Give it **Object Read & Write**, for this bucket only. Copy the Access Key ID and Secret Access Key; Cloudflare shows the secret once.
4. In Drey's setup, or Settings › Storage › Connect storage, pick **Cloudflare R2**, paste the address and the two keys, and choose Continue.
5. On the checks step, choose **Fix it for me** under browser uploads. If the token can't change bucket settings, paste the rule Drey shows into the bucket's Settings › CORS policy in Cloudflare.

## Move a bucket from Amazon S3 to R2

Moving keeps everything Drey knows about your files: tags, albums, stars, shares, places and activity. Drey finds files by their paths, so the copy must have the same paths and the bucket the same name.

1. **Bring files back from Archive and Deep freeze first.** Copying tools can't read them until they are back. Drey's Cost page shows how much is in each place.
2. **Make the R2 bucket with the same name** as the S3 bucket, and an API token for it, as above. An S3 name with dots in it can't be used on R2; connect a new R2 bucket instead.
3. **Copy the files** with [rclone](https://rclone.org). Use your own keys, region and account id:

   ```sh
   rclone config create s3src s3 provider=AWS access_key_id=AKIA... secret_access_key=... region=ap-south-1
   rclone config create r2dst s3 provider=Cloudflare access_key_id=... secret_access_key=... endpoint=https://<account id>.r2.cloudflarestorage.com no_check_bucket=true
   rclone copy s3src:family-drive r2dst:family-drive --progress --transfers 16 --create-empty-src-dirs --s3-directory-markers
   rclone check s3src:family-drive r2dst:family-drive --one-way
   ```

   `rclone check` must report no differences before you go on. Running `rclone copy` again only copies what is missing.
4. **Point Drey at the copy.** In Settings › Storage, choose **Edit access** on the bucket, pick **Cloudflare R2**, paste the S3 API address and the token's keys, and choose **Test and move**. Drey looks for 20 of your files in the new bucket and refuses if any are missing, then reads the new bucket again.
5. **Check storage** on the same card and let Drey add the browser upload rule.
6. Keep the S3 bucket until you have used Drey on R2 for a few days, then delete it in Amazon.

Folder rules, locks and bring-backs belong to the Amazon bucket, so Drey drops them when it moves. Requests waiting for your OK to move files to Archive are cancelled.

## Costs

Drey's Cost page uses Cloudflare's list prices, checked on 2026-12-08: $0.015 per GB a month for storage, $4.50 per million writes and lists, $0.36 per million reads, and nothing for files sent out. Cloudflare's monthly free allowance (10 GB and some requests) is not taken off, so the estimate runs slightly high. Cloudflare has announced $0.0185 per GB for new accounts from 1 January 2027 and for existing ones from 15 March 2027.

Copying out of S3 is charged by Amazon as data sent out. Check your AWS bill for the move.
