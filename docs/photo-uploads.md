# Direct photo uploads

The browser uploads photos to private R2 storage with a five-minute presigned S3 PUT URL. The Worker receives JSON, not the photo body. It checks the account and listing before it signs the URL. The signature binds the file type and byte count.

Completion checks the current listing state, stored size, content type, and file header. It copies the temporary object to a new final key only if its ETag still matches. Only then does it store photo metadata. Reusing an upload URL cannot change a final photo.

If the database cannot confirm an uncertain commit, completion keeps the final object to protect any committed photo. This can leave an unreferenced object that needs manual cleanup; do not expire final keys automatically.

JPEG, PNG, and WebP files can be up to 5 MiB. There is no megapixel cap or full image decoding. Header checks do not prove that a file renders correctly. This is the chosen quick-check policy for Workers Free.

## Live setup

These settings are required before live uploads work. This code change does not set them on Cloudflare.

1. Set these server-side values for each Worker environment. The S3 bucket must match its private `PHOTOS` binding. Keep access keys out of source, browser variables, and logs.

   | Name | Value |
   | --- | --- |
   | `PHOTO_S3_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
   | `PHOTO_S3_BUCKET` | The bucket used by `PHOTOS` |
   | `PHOTO_S3_ACCESS_KEY_ID` | R2 S3 access key with object read/write access to that bucket |
   | `PHOTO_S3_SECRET_ACCESS_KEY` | The matching secret key |

2. Set bucket CORS for the actual app origins, including the preview origin when needed. Allow `PUT` and the `Content-Type` header. Do not enable public bucket access. Treat signed URLs as temporary access tokens.
3. Set a one-day object-expiry rule for the `staging/` prefix only. It removes abandoned uploads and temporary objects recreated with an unexpired URL. Do not expire final photos.

## Local tests

Wrangler serves the local S3 API at `/cdn-cgi/local/r2/s3`. The synthetic credentials in `wrangler.jsonc` apply only to its local bucket. They cannot access real R2. The dev signer accepts loopback origins only; the Compose test service shares the app network and uses `127.0.0.1`.

Local tests use real S3 signature checks, conditional copies, and an isolated PostgreSQL 18 database. They do not prove production R2 setup or full image integrity.

### Docker browser ports

The local signer uses the request origin for browser upload URLs and server-side copy URLs. Use the same random port on the host and in the container for Docker browser tests. Publish the host port on loopback. Vite, health checks, and readiness checks must use that port.

With different ports, the browser PUT can succeed while completion calls a port that is not listening inside the container.

References: [presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/), [bucket CORS](https://developers.cloudflare.com/r2/buckets/cors/), and [local R2 S3](https://developers.cloudflare.com/r2/local-development/#serve-buckets-over-the-s3-api).
